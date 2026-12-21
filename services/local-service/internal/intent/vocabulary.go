package intent

// These optional retrieval cues are indexed by tool or declared action.
// They never select an installed copy or authorize sharing any values.
var skillAliases = map[string][]string{
	"ocr": {
		"ocr", "extract text", "read text", "recognize text", "scan text", "scan the receipt", "pull the text", "get the text", "read the words", "extract the code", "\u8bc6\u522b\u56fe\u7247", "\u8bc6\u522b\u8fd9\u5f20", "\u8bc6\u522b\u7167\u7247", "\u63d0\u53d6\u8fd9\u5f20", "read the numbers", "extract the date", "serial number", "tracking number",
		"recognize the letters", "read the screenshot", "extract the words", "\u8bc6\u522b\u53d1\u7968",
		"\u8bc6\u522b\u5c0f\u7968", "\u56fe\u7247\u8bc6\u522b", "\u622a\u56fe\u8f6c\u6587\u5b57",
		"\u8bc6\u522b\u6587\u5b57", "\u6587\u5b57\u8bc6\u522b", "\u63d0\u53d6\u6587\u5b57",
		"\u8bc6\u522b\u622a\u56fe", "\u56fe\u7247\u8f6c\u6587\u5b57", "\u63d0\u53d6\u56fe\u7247",
		"\u622a\u56fe\u6587\u5b57", "\u626b\u63cf\u6587\u5b57",
	},
	"transcribe": {
		"transcribe", "transcription", "transcript", "speech to text", "audio to text", "verbatim transcript", "\u9010\u5b57\u7a3f", "\u6587\u5b57\u7a3f",
		"\u8bed\u97f3\u53d8\u6210\u6587\u5b57", "\u5f55\u97f3\u8f6c", "\u97f3\u9891\u8f6c",
		"\u8bed\u97f3\u8f6c", "\u8f6c\u5199", "\u8f6c\u5f55", "\u542c\u5199",
	},
	"remove-background": {
		"remove background", "remove the background", "transparent background", "cut out the subject", "\u80cc\u666f\u62a0\u6389", "\u80cc\u666f\u53bb\u6389", "\u53ea\u7559\u4e3b\u4f53",
		"\u62a0\u56fe", "\u62a0\u4e2a\u56fe", "\u62a0\u51fa\u6765", "\u53bb\u6389\u80cc\u666f", "\u79fb\u9664\u80cc\u666f", "\u53bb\u80cc\u666f",
		"\u900f\u660e\u80cc\u666f",
	},
	"generate-image": {
		"generate an image", "generate a picture", "create an image", "draw", "paint a picture",
		"make an image", "make a picture", "create a picture", "illustrate", "illustration", "design a poster", "\u5e2e\u6211\u753b", "\u7ed9\u6211\u753b", "\u753b\u5417", "\u751f\u6210\u56fe\u7247",
		"\u751f\u6210\u56fe\u50cf", "\u751f\u6210\u4e00\u5f20", "\u753b\u4e00", "\u753b\u5f20", "\u753b\u4e2a", "\u753b\u5e45",
		"\u7ed8\u5236", "\u751f\u56fe",
	},
	"search-documents": {
		"search documents", "check my documents", "look through my files", "search the local files", "search my documents", "search my local", "document search",
		"search the library", "\u6587\u6863\u5e93", "\u641c\u7d22\u6587\u6863", "\u67e5\u627e\u6587\u6863",
		"\u641c\u6587\u6863", "\u672c\u5730\u6587\u6863", "\u641c\u4e00\u4e0b\u6587\u6863",
	},
}

var actionAliases = map[string][]string{
	"receipt.add": {
		"receipt", "receipts", "ledger", "record an expense", "log expenses", "track expenses",
		"record expenses", "meal expenses", "\u9910\u8d39", "\u8f66\u8d39", "\u8d26\u672c", "\u652f\u51fa", "\u5f00\u9500", "\u6d88\u8d39\u8bb0\u5f55",
		"\u8bb0\u8d26", "\u8bb0\u5230", "\u8bb0\u5165", "\u8bb0\u4e00\u7b14", "\u5c0f\u7968", "\u6536\u636e", "\u53d1\u7968",
		"\u8d26\u5355", "\u62a5\u9500",
	},
	"sheets.prepare": {
		"calculate", "calculator", "compare plans", "compare prices", "price difference", "\u7b97\u4e0b", "\u7b97\u5dee\u4ef7", "\u6bd4\u4ef7", "work out the cost", "\u8ba1\u7b97\u5668",
		"\u5e2e\u6211\u8ba1\u7b97", "\u8ba1\u7b97\u9762\u79ef", "\u8ba1\u7b97\u4e00\u4e0b", "\u7b97\u51fa",
		"\u8ba1\u7b97\u8d39\u7528", "\u7b97\u4e00\u4e0b", "\u7b97\u7b97", "\u7b97\u4e00\u7b97",
		"\u6708\u4f9b", "\u6bd4\u8f83\u65b9\u6848",
	},
	"review.addQuestion": {
		"review japanese", "japanese flashcards", "japanese vocabulary", "japanese practice", "japanese words",
		"\u590d\u4e60\u65e5\u8bed", "\u65e5\u8bed\u590d\u4e60", "\u65e5\u8bed\u9898",
		"\u65e5\u8bed\u5355\u8bcd", "\u65e5\u8bed\u5361\u7247", "\u65e5\u8bed\u8bcd\u6c47",
	},
	"schedule.prepare": {"schedule a meeting", "schedule an event", "add to my calendar", "\u5b89\u6392\u4f1a\u8bae", "\u6dfb\u52a0\u65e5\u7a0b", "\u52a0\u5165\u65e5\u5386"},
	"inbox.add":        {"save for reading", "read later", "bookmark this", "\u7a0d\u540e\u8bfb", "\u6536\u85cf\u6587\u7ae0"},
}
