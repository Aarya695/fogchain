class ApiError(Exception):
    def __init__(self, status_code: int, code: str, message: str):
        self.status_code = status_code
        self.code = code
        self.message = message
        super().__init__(message)


class RepositoryNotFound(ApiError):
    def __init__(self, resource: str):
        super().__init__(404, "not_found", f"{resource} was not found")


class RepositoryConflict(ApiError):
    def __init__(self, message: str, code: str = "version_conflict"):
        super().__init__(409, code, message)


class SessionExpired(ApiError):
    def __init__(self):
        super().__init__(410, "session_expired", "session has expired")


class RepositoryItemTooLarge(ApiError):
    def __init__(self, size_bytes: int):
        super().__init__(
            413,
            "dynamodb_item_too_large",
            f"serialized DynamoDB item exceeds the 400 KiB safety limit ({size_bytes} bytes)",
        )
