"""Consistent title and textarea tokenization across supported Python releases."""

from html import unescape
from html.parser import HTMLParser


# Newer maintenance releases tokenize RCDATA natively. On older releases,
# reuse the raw-text tokenizer and decode character references in the callback.
_LEGACY_RCDATA = () if hasattr(HTMLParser, "RCDATA_CONTENT_ELEMENTS") else ("title", "textarea")


class HTMLSourceParser(HTMLParser):
    CDATA_CONTENT_ELEMENTS = (*HTMLParser.CDATA_CONTENT_ELEMENTS, *_LEGACY_RCDATA)

    def decode_text(self, data: str) -> str:
        if self.cdata_elem in _LEGACY_RCDATA:
            return unescape(data)
        return data

    def close(self) -> None:
        super().close()
        if self.cdata_elem in _LEGACY_RCDATA:
            # The legacy tokenizer buffers text until the closing tag. HTML
            # also retains this text if the document ends first.
            if self.rawdata:
                self.handle_data(self.rawdata)
                self.rawdata = ""
            self.clear_cdata_mode()
