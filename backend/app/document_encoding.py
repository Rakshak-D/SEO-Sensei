"""Select a decoder and retain the evidence behind the selection."""

from __future__ import annotations

import re
from codecs import BOM_UTF8, BOM_UTF16_BE, BOM_UTF16_LE
from dataclasses import dataclass
from email.message import Message
from html.parser import HTMLParser

from webencodings import Encoding, UTF8, lookup


_PRESCAN_BYTES = 1024
_BOMS = ((BOM_UTF8, "utf-8"), (BOM_UTF16_LE, "utf-16le"), (BOM_UTF16_BE, "utf-16be"))
_XML_ENCODING = re.compile(r"""^<\?xml\s+[^>]*?\bencoding\s*=\s*(["'])([\w.-]+)\1[^>]*\?>""", re.ASCII)


@dataclass(frozen=True)
class DocumentEncoding:
    name: str
    source: str | None
    replaced_invalid_bytes: bool

    @property
    def evidence(self) -> str:
        if self.source is None:
            observed = "No supported encoding declaration was found. Decoded using the UTF-8 fallback."
        else:
            observed = f"Decoded as {self.name} from the {self.source}."
        if self.replaced_invalid_bytes:
            observed += " Invalid byte sequences were replaced. Text evidence may be incomplete."
        return observed


def _charset_parameter(content_type: str) -> str:
    message = Message()
    message["Content-Type"] = content_type
    label = message.get_param("charset")
    return label if isinstance(label, str) else ""


def supported_encoding(label: str) -> Encoding | None:
    encoding = lookup(label) if len(label) <= 64 and label.isascii() else None
    return encoding if encoding and encoding.name != "replacement" else None


class _MetaEncodingParser(HTMLParser):
    def __init__(self) -> None:
        super().__init__(convert_charrefs=False)
        self.encoding: Encoding | None = None
        self._ignored: list[str] = []

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        if tag in {"template", "noscript", "title", "textarea"}:
            self._ignored.append(tag)
        if tag != "meta" or self.encoding is not None or self._ignored:
            return
        attributes: dict[str, str] = {}
        for name, value in attrs:
            attributes.setdefault(name, value or "")
        label = attributes.get("charset")
        if label is None and attributes.get("http-equiv", "").strip().lower() == "content-type":
            label = _charset_parameter(attributes.get("content", ""))
        encoding = supported_encoding(label or "")
        if encoding and encoding.name in {"utf-16le", "utf-16be"}:
            encoding = UTF8
        if encoding and encoding.name == "x-user-defined":
            encoding = lookup("windows-1252")
        self.encoding = encoding

    def handle_endtag(self, tag: str) -> None:
        if self._ignored and tag == self._ignored[-1]:
            self._ignored.pop()


def _select(body: bytes, content_type: str, *, xhtml: bool) -> tuple[Encoding, str | None, int]:
    for marker, label in _BOMS:
        if body.startswith(marker):
            return lookup(label), "byte-order mark", len(marker)

    transport = supported_encoding(_charset_parameter(content_type))
    if transport:
        return transport, "HTTP Content-Type header", 0

    prefix = body[:_PRESCAN_BYTES].decode("latin-1")
    if not xhtml:
        parser = _MetaEncodingParser()
        parser.feed(prefix)
        if parser.encoding:
            return parser.encoding, "HTML meta declaration", 0

    if body.startswith(b"<\x00?\x00x\x00"):
        return lookup("utf-16le"), "XML byte signature", 0
    if body.startswith(b"\x00<\x00?\x00x"):
        return lookup("utf-16be"), "XML byte signature", 0
    declaration = _XML_ENCODING.match(prefix)
    if declaration and (encoding := supported_encoding(declaration[2])):
        return encoding, "XML declaration", 0
    return UTF8, None, 0


def decode_document(body: bytes, content_type: str, *, xhtml: bool) -> tuple[str, DocumentEncoding]:
    encoding, source, offset = _select(body, content_type, xhtml=xhtml)
    payload = memoryview(body)[offset:]
    try:
        text, _ = encoding.codec_info.decode(payload, "strict")
    except UnicodeDecodeError:
        text, _ = encoding.codec_info.decode(payload, "replace")
        return text, DocumentEncoding(encoding.name, source, replaced_invalid_bytes=True)
    return text, DocumentEncoding(encoding.name, source, replaced_invalid_bytes=False)
