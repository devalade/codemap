use std::fmt;

pub struct SessionService;

impl SessionService {
    pub fn create(&self, user_id: &str) -> String {
        user_id.to_string()
    }
}

pub fn reset_password(token: &str, password: &str) -> bool {
    let _ = fmt::Write;
    !token.is_empty() && !password.is_empty()
}
