package intent

// Synthetic training data only. Empty labels teach the classifier to
// distinguish conversation about a task from requests to perform one.
var seeds = []Example{
	{"extract the text from this screenshot", []Kind{Skill}},
	{"\u5e2e\u6211\u8bc6\u522b\u8fd9\u5f20\u56fe\u7247\u4e0a\u7684\u6587\u5b57", []Kind{Skill}},
	{"open the app for tracking my expenses", []Kind{App}},
	{"\u5e2e\u6211\u8bb0\u4e00\u7b14\u5348\u9910\u8d26\u5355", []Kind{App}},
	{"what is my saved preference for coffee", []Kind{Memory}},
	{"\u4f60\u8fd8\u8bb0\u5f97\u6211\u559c\u6b22\u4ec0\u4e48\u5496\u5561\u5417", []Kind{Memory}},
	{"can you tell me a joke", nil},
	{"\u4f60\u597d\uff0c\u8bf7\u4ecb\u7ecd\u4e00\u4e0b\u81ea\u5df1", nil},

	{"please transcribe this recording into text", []Kind{Skill}},
	{"\u628a\u4f1a\u8bae\u5f55\u97f3\u8f6c\u6210\u6587\u5b57", []Kind{Skill}},
	{"calculate the total cost for me", []Kind{App}},
	{"\u7b97\u4e00\u4e0b\u8fd9\u7b14\u8d37\u6b3e\u7684\u6708\u4f9b", []Kind{App}},
	{"use my usual settings for the project", []Kind{Memory}},
	{"\u6839\u636e\u6211\u4e4b\u524d\u4fdd\u5b58\u7684\u9879\u76ee\u504f\u597d\u5199", []Kind{Memory}},
	{"what is OCR and how does it work", nil},
	{"\u4ecb\u7ecd\u4e00\u4e0b\u8bed\u97f3\u8bc6\u522b\u7684\u539f\u7406", nil},

	{"cut out the subject and remove the background", []Kind{Skill}},
	{"\u7ed9\u7167\u7247\u53bb\u6389\u80cc\u666f", []Kind{Skill}},
	{"I want to review today's Japanese flashcards", []Kind{App}},
	{"\u4eca\u5929\u8be5\u590d\u4e60\u54ea\u4e9b\u65e5\u8bed\u9898", []Kind{App}},
	{"remember my preferred writing style", []Kind{Memory}},
	{"\u6211\u7684\u5199\u4f5c\u98ce\u683c\u662f\u4ec0\u4e48", []Kind{Memory}},
	{"tell me about the history of Japan", nil},
	{"\u5199\u4e00\u9996\u5173\u4e8e\u6d77\u8fb9\u7684\u8bd7", nil},

	{"generate a picture of a lighthouse", []Kind{Skill}},
	{"\u753b\u4e00\u5f20\u6708\u4eae\u7684\u63d2\u753b", []Kind{Skill}},
	{"launch my recipe organizer", []Kind{App}},
	{"\u6253\u5f00\u6211\u7684\u98df\u8c31\u5e94\u7528", []Kind{App}},
	{"what was my dog's name again", []Kind{Memory}},
	{"\u4e0a\u6b21\u63d0\u5230\u7684\u5ba0\u7269\u53eb\u4ec0\u4e48\u540d\u5b57", []Kind{Memory}},
	{"explain the difference between an image and a photo", nil},
	{"\u4ec0\u4e48\u662f\u56fe\u7247\u751f\u6210\u6a21\u578b", nil},

	{"search my local documents for the contract", []Kind{Skill}},
	{"\u5728\u672c\u5730\u6587\u6863\u5e93\u91cc\u641c\u7d22\u5408\u540c", []Kind{Skill}},
	{"scan the receipt and add it to my ledger", []Kind{Skill, App}},
	{"\u63d0\u53d6\u5c0f\u7968\u6587\u5b57\u7136\u540e\u8bb0\u8d26", []Kind{Skill, App}},
	{"draw a picture in my favorite colors", []Kind{Skill, Memory}},
	{"\u7528\u6211\u6700\u559c\u6b22\u7684\u989c\u8272\u751f\u6210\u56fe\u7247", []Kind{Skill, Memory}},
	{"how do calculators work", nil},
	{"\u4e0d\u7528\u6253\u5f00\u5e94\u7528\uff0c\u76f4\u63a5\u56de\u7b54", nil},

	{"run OCR on this PDF", []Kind{Skill}},
	{"\u5e2e\u6211\u62a0\u56fe", []Kind{Skill}},
	{"add this receipt to my expenses", []Kind{App}},
	{"\u590d\u4e60\u65e5\u8bed\u5355\u8bcd", []Kind{App}},
	{"use my saved budget to compare these plans", []Kind{App, Memory}},
	{"\u6309\u7167\u6211\u4e4b\u524d\u7684\u9884\u7b97\u7b97\u4e00\u4e0b", []Kind{App, Memory}},
	{"just chat without opening any apps", nil},
	{"\u4eca\u5929\u5929\u6c14\u600e\u4e48\u6837", nil},

	{"Show my recent receipts", []Kind{App}},
	{"log my parking expense", []Kind{App}},
	{"\u5e2e\u6211\u8ba1\u7b97\u8fd8\u6b3e\u91d1\u989d", []Kind{App}},
	{"\u628a\u8bed\u97f3\u53d8\u6210\u6587\u5b57", []Kind{Skill}},
	{"\u8bc6\u522b\u53d1\u7968\u4fe1\u606f", []Kind{Skill}},
	{"what is speech to text", nil},
	{"what does a calculator do", nil},
	{"explain how image recognition works", nil},
	{"\u56fe\u50cf\u751f\u6210\u7684\u539f\u7406\u662f\u4ec0\u4e48", nil},
	{"\u8bf7\u6309\u6211\u5e38\u7528\u7684\u5206\u7c7b\u6574\u7406\u8fd9\u4e9b\u8d44\u6599", []Kind{Memory}},
	{"\u67e5\u8be2\u8d26\u5355\u5e76\u53c2\u8003\u6211\u5e38\u7528\u7684\u62a5\u9500\u7c7b\u522b", []Kind{App, Memory}},

	{"why do people keep receipts", nil},
	{"\u4e3a\u4ec0\u4e48\u8981\u8bb0\u8d26", nil},
	{"what are the benefits of tracking expenses", nil},
	{"\u804a\u804a\u8bb0\u8d26\u7684\u597d\u5904", nil},
	{"show my ledger", []Kind{App}},
	{"\u5e2e\u6211\u8bb0\u8d26", []Kind{App}},
	{"check my usual expense categories", []Kind{Memory}},
	{"\u6211\u4e4b\u524d\u628a\u8f66\u8d39\u653e\u5728\u54ea\u4e2a\u5206\u7c7b", []Kind{Memory}},
	{"scan this taxi receipt and record it under my usual category", []Kind{Skill, App, Memory}},
	{"\u5e2e\u6211\u8bc6\u522b\u53d1\u7968\u5e76\u6309\u4ee5\u524d\u7684\u5206\u7c7b\u8bb0\u4e00\u7b14", []Kind{Skill, App, Memory}},
}

// Aliases are short local retrieval cues. App keys are normalized manifest
// identifiers, so renaming an installed copy does not lose its vocabulary.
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

var appAliases = map[string][]string{
	"receipt ledger": {
		"receipt", "receipts", "ledger", "record an expense", "log expenses", "track expenses",
		"record expenses", "meal expenses", "\u9910\u8d39", "\u8f66\u8d39", "\u8d26\u672c", "\u652f\u51fa", "\u5f00\u9500", "\u6d88\u8d39\u8bb0\u5f55",
		"\u8bb0\u8d26", "\u8bb0\u5230", "\u8bb0\u5165", "\u8bb0\u4e00\u7b14", "\u5c0f\u7968", "\u6536\u636e", "\u53d1\u7968",
		"\u8d26\u5355", "\u62a5\u9500",
	},
	"calca": {
		"calculate", "calculator", "compare plans", "compare prices", "price difference", "\u7b97\u4e0b", "\u7b97\u5dee\u4ef7", "\u6bd4\u4ef7", "work out the cost", "\u8ba1\u7b97\u5668",
		"\u5e2e\u6211\u8ba1\u7b97", "\u8ba1\u7b97\u9762\u79ef", "\u8ba1\u7b97\u4e00\u4e0b", "\u7b97\u51fa",
		"\u8ba1\u7b97\u8d39\u7528", "\u7b97\u4e00\u4e0b", "\u7b97\u7b97", "\u7b97\u4e00\u7b97",
		"\u6708\u4f9b", "\u6bd4\u8f83\u65b9\u6848",
	},
	"japanese review book": {
		"review japanese", "japanese flashcards", "japanese vocabulary", "japanese practice", "japanese words",
		"\u590d\u4e60\u65e5\u8bed", "\u65e5\u8bed\u590d\u4e60", "\u65e5\u8bed\u9898",
		"\u65e5\u8bed\u5355\u8bcd", "\u65e5\u8bed\u5361\u7247", "\u65e5\u8bed\u8bcd\u6c47",
	},
}
