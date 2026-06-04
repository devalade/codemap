// Extract symbols and imports via go/packages (requires Go on PATH).
package main

import (
	"encoding/json"
	"go/ast"
	"go/token"
	"os"
	"path/filepath"
	"golang.org/x/tools/go/packages"
)

type input struct {
	Root  string   `json:"root"`
	Files []string `json:"files"`
}

type symbolOut struct {
	Kind          string `json:"kind"`
	Name          string `json:"name"`
	QualifiedName string `json:"qualifiedName"`
	StartLine     int    `json:"startLine"`
	StartCol      int    `json:"startCol"`
	EndLine       int    `json:"endLine"`
	EndCol        int    `json:"endCol"`
	Signature     string `json:"signature,omitempty"`
}

type importOut struct {
	Module string `json:"module"`
	Line   int    `json:"line"`
	Col    int    `json:"col"`
}

type fileOut struct {
	FilePath     string      `json:"filePath"`
	Package      string      `json:"package"`
	Symbols      []symbolOut `json:"symbols"`
	Imports      []importOut `json:"imports"`
	Error        string      `json:"error,omitempty"`
}

type output struct {
	Files []fileOut `json:"files"`
	Error string    `json:"error,omitempty"`
}

func main() {
	if len(os.Args) < 2 {
		emit(output{Error: "usage: extract <root> (stdin: {\"files\":[...]})"})
		os.Exit(1)
	}
	root, err := filepath.Abs(os.Args[1])
	if err != nil {
		emit(output{Error: err.Error()})
		os.Exit(1)
	}

	var in input
	if err := json.NewDecoder(os.Stdin).Decode(&in); err != nil {
		emit(output{Error: "invalid stdin JSON: " + err.Error()})
		os.Exit(1)
	}
	if len(in.Files) == 0 {
		emit(output{Files: []fileOut{}})
		return
	}

	want := make(map[string]struct{}, len(in.Files))
	for _, f := range in.Files {
		want[norm(root, f)] = struct{}{}
	}

	cfg := &packages.Config{
		Mode: packages.NeedName | packages.NeedImports | packages.NeedSyntax | packages.NeedFiles | packages.NeedModule,
		Dir:  root,
	}

	pkgs, err := packages.Load(cfg, "./...")
	if err != nil {
		emit(output{Error: err.Error()})
		os.Exit(1)
	}

	byFile := make(map[string]*fileOut)
	for _, p := range pkgs {
		if len(p.Errors) > 0 && p.Name == "" {
			continue
		}
		for i, path := range p.GoFiles {
			np := norm(root, path)
			if _, ok := want[np]; !ok {
				continue
			}
			fo := &fileOut{
				FilePath: rel(root, np),
				Package:  p.Name,
				Symbols:  []symbolOut{},
				Imports:  []importOut{},
			}
			if p.Name == "" {
				fo.Error = "package load failed"
			}
			for impPath := range p.Imports {
				fo.Imports = append(fo.Imports, importOut{Module: impPath, Line: 1, Col: 0})
			}
			if i < len(p.Syntax) && p.Syntax[i] != nil {
				collectSymbols(p.Name, p.Fset, p.Syntax[i], fo)
			}
			byFile[np] = fo
		}
	}

	out := output{Files: make([]fileOut, 0, len(in.Files))}
	for _, f := range in.Files {
		np := norm(root, f)
		if fo, ok := byFile[np]; ok {
			out.Files = append(out.Files, *fo)
		} else {
			out.Files = append(out.Files, fileOut{
				FilePath: f,
				Error:    "file not in go/packages result",
			})
		}
	}
	emit(out)
}

func collectSymbols(pkg string, fset *token.FileSet, file *ast.File, fo *fileOut) {
	ast.Inspect(file, func(n ast.Node) bool {
		switch node := n.(type) {
		case *ast.FuncDecl:
			name := node.Name.Name
			kind := "function"
			qn := pkg + "." + name
			if node.Recv != nil && len(node.Recv.List) > 0 {
				kind = "method"
				recv := exprString(node.Recv.List[0].Type)
				qn = pkg + "." + recv + "." + name
			}
			start, end := posSpan(fset, node)
			fo.Symbols = append(fo.Symbols, symbolOut{
				Kind: kind, Name: name, QualifiedName: qn,
				StartLine: start.Line, StartCol: start.Col,
				EndLine: end.Line, EndCol: end.Col,
				Signature: "",
			})
		case *ast.GenDecl:
			for _, spec := range node.Specs {
				ts, ok := spec.(*ast.TypeSpec)
				if !ok {
					continue
				}
				kind := "type"
				if _, isIface := ts.Type.(*ast.InterfaceType); isIface {
					kind = "interface"
				}
				start, end := posSpan(fset, ts)
				fo.Symbols = append(fo.Symbols, symbolOut{
					Kind: kind, Name: ts.Name.Name, QualifiedName: pkg + "." + ts.Name.Name,
					StartLine: start.Line, StartCol: start.Col,
					EndLine: end.Line, EndCol: end.Col,
				})
			}
		}
		return true
	})
}

type pos struct {
	Line int
	Col  int
}

func posSpan(fset *token.FileSet, node ast.Node) (pos, pos) {
	start := fset.Position(node.Pos())
	end := fset.Position(node.End())
	return pos{Line: start.Line, Col: start.Column}, pos{Line: end.Line, Col: end.Column}
}

func exprString(expr ast.Expr) string {
	switch t := expr.(type) {
	case *ast.Ident:
		return t.Name
	case *ast.StarExpr:
		return "*" + exprString(t.X)
	case *ast.SelectorExpr:
		return exprString(t.X) + "." + t.Sel.Name
	default:
		return "Type"
	}
}

func norm(root, p string) string {
	if filepath.IsAbs(p) {
		return filepath.Clean(p)
	}
	return filepath.Clean(filepath.Join(root, filepath.FromSlash(p)))
}

func rel(root, abs string) string {
	r, err := filepath.Rel(root, abs)
	if err != nil {
		return abs
	}
	return filepath.ToSlash(r)
}

func emit(o output) {
	_ = json.NewEncoder(os.Stdout).Encode(o)
}
