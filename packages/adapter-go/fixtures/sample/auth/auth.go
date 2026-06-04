package auth

import "fmt"

type SessionService struct{}

func (s *SessionService) Create(userID string) string {
	return userID
}

func ResetPassword(token, password string) bool {
	fmt.Println("reset")
	return token != "" && password != ""
}
