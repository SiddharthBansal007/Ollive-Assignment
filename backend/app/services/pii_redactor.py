"""
PII Redaction Service

Detects and redacts common PII patterns before storing input/output previews.
Content stored in the messages table is the original user text (user-controlled);
previews in inference_logs go through this redactor.
"""
import re
from dataclasses import dataclass


@dataclass
class PIIMatch:
    pii_type: str
    pattern: re.Pattern
    replacement: str


_PATTERNS: list[PIIMatch] = [
    PIIMatch("email", re.compile(r"[a-zA-Z0-9._%+\-]+@[a-zA-Z0-9.\-]+\.[a-zA-Z]{2,}", re.I), "[EMAIL]"),
    PIIMatch("phone", re.compile(r"(\+?1[\s\-.]?)?\(?\d{3}\)?[\s\-.]?\d{3}[\s\-.]?\d{4}"), "[PHONE]"),
    PIIMatch("ssn", re.compile(r"\b\d{3}[- ]?\d{2}[- ]?\d{4}\b"), "[SSN]"),
    PIIMatch("credit_card", re.compile(r"\b(?:\d[ \-]?){13,16}\b"), "[CARD]"),
    PIIMatch("ip_address", re.compile(r"\b(?:\d{1,3}\.){3}\d{1,3}\b"), "[IP]"),
    PIIMatch("api_key", re.compile(r"\b(sk|pk|api|key)[-_]?[a-zA-Z0-9]{20,}\b", re.I), "[API_KEY]"),
]


class PIIRedactor:
    def redact(self, text: str) -> str:
        for match in _PATTERNS:
            text = match.pattern.sub(match.replacement, text)
        return text

    def detect(self, text: str) -> list[str]:
        """Return list of PII types found in text."""
        found = []
        for match in _PATTERNS:
            if match.pattern.search(text):
                found.append(match.pii_type)
        return found
