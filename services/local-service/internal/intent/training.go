package intent

import (
	"math/rand/v2"
	"strings"
)

// Expand compatible verb/object groups only. Include both indirect requests
// and direct commands, and use the same topics in discussions and refusals.
// All examples are authored locally. No catalog entries or drafts enter here.
func trainingExamples() []Example {
	seen := map[string]bool{}
	var out []Example
	add := func(text string, kinds []Kind) {
		key := normalize(text)
		if !seen[key] {
			seen[key] = true
			out = append(out, Example{text, kinds})
		}
	}
	for _, e := range seeds {
		add(e.Text, e.Kinds)
	}
	expand := func(kinds []Kind, forms, actions, objects string) {
		for _, action := range strings.Split(actions, "|") {
			for _, object := range strings.Split(objects, "|") {
				request := strings.ReplaceAll(action, "#", object)
				for _, form := range strings.Split(forms, "|") {
					add(strings.ReplaceAll(form, "#", request), kinds)
				}
			}
		}
	}
	const en = "#|please #|could you # for me"
	const zh = "#|\u9ebb\u70e6\u5e2e\u6211#|\u6211\u60f3\u8981#"
	const plain = "#"
	skill, app, memory := []Kind{Skill}, []Kind{App}, []Kind{Memory}

	expand(skill, en,
		"extract the words in #|read the text on #|scan # for text|convert # to text|run OCR on #",
		"a ticket|the attached picture|this printed page|that PDF|my screenshot|the scanned article|this menu")
	expand(skill, zh,
		"\u8bc6\u522b#\u91cc\u7684\u6587\u5b57|\u628a#\u8f6c\u6210\u6587\u5b57|\u626b\u63cf#\u63d0\u53d6\u6587\u5b57|\u8bfb\u53d6#\u4e0a\u7684\u5b57|\u63d0\u53d6#\u7684\u6587\u672c",
		"\u8fd9\u5f20\u622a\u56fe|\u76f8\u7247|\u7167\u7247|\u8fd9\u4efd\u5408\u540c|\u5c4f\u5e55\u5feb\u7167|\u624b\u5199\u7b14\u8bb0|\u8fd9\u4e2a\u83dc\u5355")
	expand(skill, en,
		"transcribe #|convert # to text|write down the speech from #|turn # into a transcript|make a transcription of #",
		"the meeting audio|this voice message|the recording|my microphone input|a lecture|our podcast|the interview")
	expand(skill, zh,
		"\u8f6c\u5199#|\u628a#\u8f6c\u6210\u6587\u5b57|\u5c06#\u8f6c\u5f55\u6210\u6587\u5b57|\u542c\u5199#|\u7ed9#\u505a\u8bed\u97f3\u8f6c\u5199",
		"\u4e00\u6bb5\u5f55\u97f3|\u8fd9\u6761\u8bed\u97f3|\u4f1a\u8bae\u97f3\u9891|\u8bbf\u8c08|\u8bfe\u5802\u5f55\u97f3|\u624b\u673a\u5f55\u97f3|\u4eca\u5929\u7684\u64ad\u5ba2")
	expand(skill, en,
		"cut out #|remove the background behind #|isolate # from the background|give # a transparent background",
		"the cat|the product|the foreground object|my profile photo|this logo|the main subject|the model")
	expand(skill, zh,
		"\u53bb\u6389#\u7684\u80cc\u666f|\u628a#\u62a0\u51fa\u6765|\u7ed9#\u62a0\u56fe|\u628a#\u505a\u6210\u900f\u660e\u80cc\u666f|\u79fb\u9664#\u5468\u56f4\u7684\u80cc\u666f",
		"\u4e3b\u89d2|\u5c0f\u72d7|\u8fd9\u4ef6\u8863\u670d|\u82b1\u74f6|\u5546\u54c1\u56fe\u7247|\u5934\u50cf|\u4eba\u7269")
	expand(skill, en,
		"draw #|create a picture of #|generate an illustration of #|paint #|make an image of #",
		"a mountain cabin|a street scene|a friendly robot|a red bicycle|a watercolor landscape|my coastal village|a family picnic")
	expand(skill, zh,
		"\u753b\u4e00\u5e45#|\u751f\u6210\u4e00\u5f20#\u7684\u56fe\u7247|\u7ed8\u5236#|\u5e2e\u5fd9\u753b\u4e2a#|\u5236\u4f5c#\u7684\u63d2\u753b",
		"\u6c5f\u5357\u6c34\u4e61|\u6728\u5c4b|\u5f69\u8272\u6d77\u62a5|\u661f\u7a7a|\u6c34\u5f69\u753b|\u96ea\u5c71|\u672a\u6765\u57ce\u5e02")
	expand(skill, en,
		"search my documents for #|find # in my library|look for # in local documents|search the library for #",
		"the new policy|school rules|last quarter|flight times|warranty terms|the project schedule|a refund clause")
	expand(skill, zh,
		"\u5230\u672c\u5730\u6587\u6863\u91cc\u627e#|\u4ece\u6587\u6863\u5e93\u641c\u7d22#|\u68c0\u7d22\u672c\u5730\u8d44\u6599\u4e2d\u7684#|\u641c\u7d22\u6587\u6863\u91cc\u7684#|\u67e5\u627e\u6587\u6863\u4e2d\u7684#",
		"\u884c\u7a0b|\u57f9\u8bad\u6750\u6599|\u79df\u623f\u4fe1\u606f|\u9879\u76ee\u671f\u9650|\u4ed8\u6b3e\u8981\u6c42|\u8d39\u7528\u6761\u6b3e|\u62a5\u9500\u653f\u7b56")

	expand(app, en,
		"record # as an expense|add # to my ledger|save the receipt for #|log # in the ledger|track my expenses for #",
		"breakfast|the taxi|train tickets|last night's meal|a business trip|supplies|the supermarket")
	expand(app, zh,
		"\u8bb0\u5f55\u4e00\u7b14#\u5f00\u9500|#\u5e2e\u6211\u8bb0\u8d26|\u628a#\u8bb0\u4e00\u7b14|#\u7684\u53d1\u7968\u9700\u8981\u62a5\u9500|\u628a#\u52a0\u5165\u8d26\u672c",
		"\u5730\u94c1\u8d39|\u4ea4\u901a\u8d39|\u65e9\u9910|\u5348\u996d|\u4f4f\u5bbf\u8d39|\u9ad8\u901f\u8d39|\u6628\u665a\u7684\u665a\u9910")
	expand(app, zh, "#\u82b1\u4e86\u5341\u516b\u5143|\u4eca\u5929#\u82b1\u8d39\u4e8c\u5341\u5757|#\u652f\u51fa\u4e94\u5341\u5143", "\u9910\u8d39|\u6253\u8f66\u8d39|\u5348\u9910\u8d39|\u505c\u8f66\u8d39|\u665a\u9910\u8d39")
	expand(app, en,
		"calculate #|use a calculator to work out #|figure out # with a calculator|compare plans for #|work out the cost of #",
		"a new car|my mortgage|rent and utilities|a trip|school fees|my monthly payment|the loan")
	expand(app, zh,
		"\u7b97\u4e00\u4e0b#|\u6bd4\u8f83#\u7684\u4e24\u79cd\u65b9\u6848|\u7b97\u7b97#\u8981\u591a\u5c11\u94b1|\u8ba1\u7b97\u4e00\u4e0b#|\u7528\u8ba1\u7b97\u5668\u7b97#",
		"\u8d37\u6b3e\u5229\u606f|\u4fdd\u9669\u8d39\u7528|\u8f66\u8d37\u6708\u4f9b|\u79df\u8f66\u8d39\u7528|\u623f\u8d37|\u65c5\u884c\u9884\u7b97|\u5546\u54c1\u603b\u4ef7")
	expand(app, en,
		"review #|help me practice #|quiz me on #|pull up #",
		"Japanese flashcards|the Japanese review deck|Japanese vocabulary|Japanese words from class|my Japanese questions")
	expand(app, zh,
		"\u590d\u4e60\u4e00\u4e0b#|\u6253\u5f00#|\u6211\u4eca\u5929\u8981\u590d\u4e60#|\u7ec3\u4e00\u7ec3#",
		"\u65e5\u8bed\u9898|\u65e5\u8bed\u8bcd\u6c47|\u65e5\u8bed\u590d\u4e60\u5361|\u65e5\u8bed\u5355\u8bcd|\u65e5\u8bed\u5361\u7247")
	expand(app, en, "open #|launch #|bring up #|go to #",
		"the recipe app|my time tracker|my expense tracker|my budget planner|my calculator|the journal app|my study cards")
	expand(app, zh, "\u5e2e\u6211\u6253\u5f00#|\u542f\u52a8#|\u8fdb\u5165#|\u6253\u5f00#\u5e94\u7528", "\u98df\u8c31|\u8ba1\u65f6\u5668|\u8bb0\u8d26\u672c|\u5355\u8bcd\u672c|\u65c5\u884c\u89c4\u5212|\u9605\u8bfb\u6e05\u5355|\u65e5\u8bb0")

	expand(memory, en,
		"what was my preferred #|do you remember my #|recall my usual #|check my saved #|use my previous #",
		"coffee order|editor|travel budget|style guide|project name|writing style|color scheme|expense category|meal preference|language")
	expand(memory, zh,
		"\u8fd8\u8bb0\u5f97\u6211\u7684#\u5417|\u53c2\u8003\u6211\u4e4b\u524d\u7684#|\u6309\u6211\u5e38\u7528\u7684#\u6574\u7406|\u7528\u6211\u4fdd\u5b58\u7684#|\u6211\u4e0a\u6b21\u8bf4\u7684#\u662f\u4ec0\u4e48",
		"\u4ea4\u901a\u8d39\u5206\u7c7b|\u5496\u5561\u53e3\u5473|\u6635\u79f0|\u996e\u98df\u504f\u597d|\u9879\u76ee\u540d\u79f0|\u65c5\u884c\u9884\u7b97|\u7f16\u8f91\u4e60\u60ef|\u5199\u4f5c\u98ce\u683c|\u9ed8\u8ba4\u8bed\u8a00|\u989c\u8272\u504f\u597d")
	expand([]Kind{Skill, App}, en,
		"scan # and add it to my ledger|extract the text on # and log the expense|OCR # and record the amount",
		"my taxi receipt|a parking ticket|the dinner receipt|that bill|this invoice")
	expand([]Kind{Skill, App}, zh,
		"\u8bc6\u522b#\u4e0a\u7684\u91d1\u989d\u5e76\u8bb0\u8d26|\u63d0\u53d6#\u6587\u5b57\u7136\u540e\u8bb0\u4e00\u7b14|\u626b\u63cf#\u5e76\u8bb0\u5f55\u652f\u51fa",
		"\u53d1\u7968|\u8f66\u7968|\u996d\u5e97\u5c0f\u7968|\u7535\u5b50\u6536\u636e|\u6c34\u8d39\u8d26\u5355")
	expand([]Kind{Skill, Memory}, en,
		"draw # in my usual style|generate an image of # in my saved colors|use my favorite palette to illustrate #",
		"the mountains|a house|a new logo|a birthday card|flowers")
	expand([]Kind{App, Memory}, zh,
		"\u6309\u6211\u5e38\u7528\u7684\u5206\u7c7b\u8bb0\u4e00\u7b14#|\u7528\u4ee5\u524d\u7684\u5206\u7c7b\u8bb0\u5f55#|\u6309\u7167\u6211\u4fdd\u5b58\u7684\u4e60\u60ef\u7ed9#\u8bb0\u8d26",
		"\u5348\u9910\u8d39|\u51fa\u5dee\u8d39\u7528|\u4ea4\u901a\u8d39|\u4f4f\u5bbf\u8d39|\u6253\u8f66\u8d39")
	expand([]Kind{Skill, App, Memory}, zh,
		"\u8bc6\u522b#\u4e0a\u7684\u91d1\u989d\u5e76\u6309\u6211\u5e38\u7528\u7684\u5206\u7c7b\u8bb0\u8d26|\u6309\u7167\u6211\u7684\u5206\u7c7b\u4e60\u60ef\u626b\u63cf#\u5e76\u62a5\u9500|\u63d0\u53d6#\u7684\u6587\u5b57\u7136\u540e\u6309\u4e0a\u6b21\u7684\u5206\u7c7b\u8bb0\u4e00\u7b14",
		"\u8fd9\u5f20\u4f4f\u5bbf\u53d1\u7968|\u9910\u996e\u5c0f\u7968|\u6628\u665a\u7684\u6253\u8f66\u7968|\u9152\u5e97\u8d26\u5355|\u7535\u5b50\u6536\u636e")
	expand([]Kind{Skill, App, Memory}, en,
		"read the text on # and log it in my usual category|scan # and use my saved categories to record the expense",
		"the grocery receipt|that taxi receipt|my dinner bill|this invoice|the receipt from work")

	expand([]Kind{Skill, App}, plain, "OCR #|read the amount on #|scan #",
		"today's receipt|the meal receipt|my hotel receipt|a taxi receipt|my bill")
	expand(skill, plain, "\u8bf7\u5e2e\u6211#|\u80fd\u4e0d\u80fd#|\u6211\u8981#|\u5e2e\u5fd9#\u53ef\u4ee5\u5417",
		"\u628a\u8bed\u97f3\u8f6c\u6587\u5b57|\u5c06\u8bbf\u8c08\u8f6c\u5199\u6210\u6587\u5b57|\u627e\u4e00\u4efd\u672c\u5730\u6587\u6863|\u753b\u5f20\u96ea\u666f|\u751f\u6210\u4e00\u5e45\u98ce\u666f\u753b|\u62a0\u56fe\u53bb\u80cc\u666f|\u641c\u4e00\u4e0b\u6587\u6863|\u626b\u63cf\u622a\u56fe")
	expand(skill, plain, "can you #|would you #|I need to #",
		"generate an image of an owl|draw an apple|read text from a picture|convert this voice recording|remove that background|search my notes")
	// Indirect requests often mention the desired output instead of the tool.
	expand(skill, plain, "can you pull # out of this image|extract # from the attachment|read # off the screenshot",
		"the tracking number|a confirmation code|the address|the expiry date|a serial number")
	expand(skill, en, "make a colorful illustration of #|create an illustration of #|design a poster showing #",
		"sailboats|a tea shop|a flower market|a mountain train")
	expand(skill, zh, "\u628a#\u6574\u7406\u6210\u6587\u5b57\u7a3f|\u7ed9#\u505a\u9010\u5b57\u7a3f|#\u80fd\u8f6c\u6210\u6587\u5b57\u5417",
		"\u8bfe\u5802\u97f3\u9891|\u91c7\u8bbf\u5185\u5bb9|\u8fd9\u6bb5\u8bed\u97f3|\u4f1a\u8bae\u5f55\u97f3")
	expand(skill, zh, "\u628a#\u7684\u80cc\u666f\u62a0\u6389|\u628a#\u80cc\u666f\u53bb\u6389|#\u53ea\u7559\u4e0b\u4e3b\u4f53",
		"\u8bc1\u4ef6\u7167|\u4eba\u50cf\u7167\u7247|\u4ea7\u54c1\u56fe|\u8fd9\u5f20\u76f8\u7247")
	expand(skill, plain, "\u60f3\u8981\u4e00\u5f20#\u5e2e\u6211\u753b\u51fa\u6765|#\u53ef\u4ee5\u753b\u5417|\u8bf7\u7ed9\u6211\u753b#",
		"\u624b\u673a\u58c1\u7eb8|\u624b\u7ed8\u5934\u50cf|\u5ba3\u4f20\u6d77\u62a5|\u98ce\u666f\u56fe")
	expand(app, zh, "\u7b97\u4e0b#\u7684\u5dee\u4ef7|\u5e2e\u6211\u5bf9\u6bd4#\u7684\u4ef7\u683c|\u7b97\u7b97#\u4e00\u5e74\u5dee\u591a\u5c11",
		"\u4e24\u4e2a\u62a5\u4ef7|\u4e0d\u540c\u5957\u9910|\u4e24\u79cd\u4f1a\u5458|\u5e74\u4ed8\u548c\u6708\u4ed8")
	expand(memory, plain, "what did I tell you about my #|remind me how I usually handle #|what was the name of my # again",
		"cat|pet|commute|coffee|travel expenses|lunch receipts|apartment")
	expand(memory, plain, "\u6211\u5e73\u65f6\u7684#\u662f\u4ec0\u4e48\u6765\u7740|\u6211\u7ed9#\u53d6\u4e86\u4ec0\u4e48\u540d\u5b57|\u6211\u8bf4\u8fc7\u7684#\u4f60\u8fd8\u6709\u5370\u8c61\u5417|\u6309\u6211\u7684\u4e60\u60ef#\u5e94\u8be5\u5f52\u5230\u54ea\u7c7b",
		"\u5ba0\u7269|\u5c0f\u732b|\u5496\u5561|\u65e9\u9910|\u8f66\u8d39|\u623f\u79df|\u8d26\u5355")
	expand([]Kind{App, Memory}, plain, "\u6309\u5e73\u5e38\u7684\u4e60\u60ef\u8bb0\u5f55#|\u53c2\u8003\u6211\u4ee5\u524d\u7684\u5206\u7c7b\u8bb0\u4e00\u7b14#", "\u5916\u5356\u652f\u51fa|\u8f66\u7968|\u8fc7\u8def\u8d39|\u665a\u9910")
	expand(nil, plain, "what's the difference between # and handwriting|explain the limits of #|would # make a good research topic|when was # invented",
		"OCR|photography|transcription|a calculator|digital art|a ledger|document search")
	expand(nil, plain, "\u8bf7\u4ecb\u7ecd#\u7684\u7528\u9014|\u7528\u4e00\u53e5\u8bdd\u89e3\u91ca#|\u5927\u5bb6\u4e3a\u4ec0\u4e48\u559c\u6b22#|#\u6709\u54ea\u4e9b\u7f3a\u70b9",
		"\u81ea\u52a8\u62a0\u56fe|\u8bed\u97f3\u8bc6\u522b|\u5f55\u97f3\u8f6c\u5199|\u8bb0\u8d26|\u751f\u6210\u56fe\u7247|\u65e5\u8bed\u590d\u4e60|\u6587\u5b57\u8bc6\u522b|\u8ba1\u7b97\u5668")
	// Hard negatives share nouns and verbs with action requests.
	expand(nil, plain,
		"tell me about #|what is #|explain how # works|why do people use #|does # actually work|write a story about #|give me the history of #|is # useful|what does # mean|how do you translate #",
		"OCR|a calculator|image generation|a transparent background|a ledger|a receipt|transcription|a photo|a coffee grinder|document search|my calculator|a Japanese flashcard|my app|expense tracking|voice recognition|a library|a local model")
	expand(nil, plain,
		"\u4ec0\u4e48\u662f#|\u89e3\u91ca\u4e00\u4e0b#\u7684\u539f\u7406|\u4e3a\u4ec0\u4e48\u9700\u8981#|\u804a\u804a#\u7684\u5386\u53f2|#\u6709\u4ec0\u4e48\u597d\u5904|\u4ecb\u7ecd\u4e00\u4e0b#|#\u662f\u4ec0\u4e48\u610f\u601d|\u4f60\u600e\u4e48\u770b#|\u8ba8\u8bba\u4e00\u4e0b#|#\u600e\u4e48\u5b9e\u73b0",
		"\u8bb0\u8d26|\u8bed\u97f3\u8f6c\u5199|\u672c\u5730\u6587\u6863|\u65e5\u8bed\u5355\u8bcd|\u753b\u753b|\u62a0\u56fe|\u56fe\u7247\u8bc6\u522b|\u8ba1\u7b97\u5668|\u56fe\u50cf\u751f\u6210|\u6587\u5b57\u8bc6\u522b|\u900f\u660e\u80cc\u666f|\u53d1\u7968|\u62a5\u9500|\u8d26\u672c|\u8bb0\u5fc6|\u590d\u4e60|\u6708\u4f9b")
	expand(nil, plain,
		"don't #|why would I #|what does it mean to #|write a guide on how to #|I used to #|I don't need you to #",
		"read text from an image|transcribe audio|calculate a budget|open my calculator|draw a portrait|save a receipt|review Japanese|remember my choices|search documents|track expenses")
	expand(nil, plain,
		"\u4e0d\u9700\u8981#|\u8bf7\u4e0d\u8981#|\u522b\u5e2e\u6211#|\u6211\u4e0d\u60f3#|\u6211\u6628\u5929\u5df2\u7ecf#\u4e86|\u5982\u4f55\u5b66\u4e60#",
		"\u63d0\u53d6\u6587\u5b57|\u5f55\u97f3\u8f6c\u6587\u5b57|\u8ba1\u7b97\u6708\u4f9b|\u751f\u6210\u56fe\u7247|\u8bb0\u8d26|\u590d\u4e60\u65e5\u8bed|\u6253\u5f00\u5e94\u7528|\u67e5\u627e\u6587\u6863|\u641c\u7d22\u672c\u5730\u8d44\u6599|\u8bc6\u522b\u5c0f\u7968")
	expand(nil, plain,
		"what are the benefits of #|what is # used for|is # necessary|tell me why # matters|can a computer understand #|what are the risks of #|I read about #|do students use #|how often do people try #",
		"OCR|a receipt|transcription|a calculator|image processing|a Japanese flashcard|voice recognition|a transparent background|a library|digital art|a ledger|expense tracking")
	expand(nil, plain,
		"I can #|can computers #|does a programmer need to #|why do people #|students often #|is it possible to #|explain what it means to #",
		"draw a diagram|generate an image|transcribe speech|open an app|recognize text|calculate interest|use Japanese flashcards|scan documents|record expenses|search my files")
	expand(nil, plain,
		"\u6211\u542c\u8bf4#\u5f88\u6d41\u884c|#\u662f\u600e\u4e48\u505a\u7684|\u4f60\u8ba4\u4e3a#\u600e\u4e48\u6837|\u5b66\u4e60#\u96be\u5417|#\u6709\u4ec0\u4e48\u4f18\u70b9|#\u662f\u5426\u6709\u6548|#\u548c\u624b\u5de5\u64cd\u4f5c\u6709\u4ec0\u4e48\u533a\u522b",
		"\u6587\u5b57\u8bc6\u522b|\u81ea\u52a8\u8f6c\u5199|\u8bb0\u8d26|\u62a0\u56fe|\u751f\u6210\u56fe\u7247|\u6587\u6863\u68c0\u7d22|\u590d\u4e60\u65e5\u8bed|\u65e5\u8bed\u5355\u8bcd|\u56fe\u50cf\u8bc6\u522b|\u81ea\u52a8\u8ba1\u7b97")
	expand(memory, plain,
		"do you remember if I #|according to my preferences do I #|did I say I #",
		"prefer tea|like black coffee|use the dark theme|drive to work|keep a journal|prefer milk")
	expand(skill, plain,
		"\u80fd#\u5417|\u73b0\u5728\u9700\u8981#|\u6211\u5e0c\u671b#|\u8bf7\u95ee\u80fd#\u5417",
		"\u753b\u5f20\u63d2\u753b|\u8f6c\u5199\u4f1a\u8bae\u8bb0\u5f55|\u542c\u5199\u8bbf\u8c08|\u751f\u6210\u56fe\u7247|\u5f55\u97f3\u8f6c\u6587\u5b57|\u505a\u5f20\u56fe|\u628a\u6587\u6863\u8f6c\u6587\u5b57|\u4ece\u6587\u6863\u4e2d\u641c\u7d22")
	expand(app, plain,
		"\u60f3#|\u80fd\u4e0d\u80fd#|\u8bf7#|\u4f60\u80fd#\u5417",
		"\u5e2e\u6211\u7b97\u7b97\u6708\u4f9b|\u7b97\u7b97\u7a0e\u8d39|\u8bb0\u5f55\u6628\u5929\u7684\u6d88\u8d39|\u5e2e\u6211\u7b97\u4e00\u4e0b|\u67e5\u67e5\u8d26\u5355|\u590d\u4e60\u65e5\u8bed\u751f\u8bcd")
	expand(skill, plain, "I need a transcript of #|make a transcript from #|please transcribe # verbatim",
		"this call|the presentation|our meeting recording|the taped interview|this audio file")
	expand(skill, plain, "pull the text from #|read the numbers in #|extract the code from #",
		"this receipt|the attached screenshot|a photo|this scan")
	expand(skill, zh, "\u7ed9#\u62a0\u4e2a\u56fe|\u628a#\u62a0\u51fa\u6765|#\u5e2e\u6211\u53bb\u4e2a\u80cc\u666f", "\u4eba\u50cf|\u8fd9\u5f20\u56fe|\u4ea7\u54c1|\u8fd9\u5f20\u7167\u7247")
	expand(skill, zh, "\u753b\u4e2a#\u5427|\u80fd\u753b\u5f20#\u5417|\u753b\u5e45#\u7ed9\u6211", "\u5361\u901a\u5934\u50cf|\u5c0f\u732b|\u6d77\u62a5|\u5168\u5bb6\u798f")
	expand(app, zh, "\u628a#\u8bb0\u5230\u8d26\u672c\u91cc|#\u8bb0\u5165\u652f\u51fa|#\u8bb0\u4e0a\u8d26", "\u623f\u79df|\u5348\u9910|\u65e5\u7528\u54c1|\u4eca\u5929\u7684\u5f00\u9500")
	expand(memory, plain, "what did I say about my #|remind me of my usual #|do you recall what my # was",
		"breakfast|budget|pet's name|commute|editor|office location")
	expand(memory, plain, "\u6211\u5bb6#\u53eb\u5565\u6765\u7740|\u6211\u5bb6#\u53eb\u4ec0\u4e48\u540d\u5b57|\u4f60\u8fd8\u8bb0\u5f97\u6211\u5bb6#\u5417",
		"\u732b\u54aa|\u5c0f\u72d7|\u5ba0\u7269|\u9e66\u9e49")
	expand(nil, plain, "translate the words #|suggest another name for #|what is the meaning of #|how do I say # in French",
		"extract text|scan a receipt|remove the background|generate images|transcribe a podcast|calculate the total")
	expand(nil, plain, "\u628a#\u7ffb\u8bd1\u6210\u82f1\u6587|#\u662f\u4ec0\u4e48\u610f\u601d|\u600e\u4e48\u89e3\u91ca#|#\u6309\u94ae\u600e\u4e48\u8bbe\u8ba1",
		"\u53d1\u7968\u8bc6\u522b|\u641c\u7d22\u6587\u6863|\u7ed8\u5236\u56fe\u7247|\u8bb0\u8d26|\u53bb\u9664\u80cc\u666f|\u8bed\u97f3\u8f6c\u5199")
	// Distinguish past activity from a follow-up asking for a new action.
	expand(nil, plain, "I already used #|we finished installing #|I closed # yesterday|I am done with #|we talked about # yesterday",
		"the receipt app|a new calculator|our journal|the ledger|my expense tracker|a drawing tool|Japanese vocabulary")
	expand(nil, plain, "\u521a\u624d\u7528\u8fc7#\u4e86|\u4eca\u5929\u5df2\u7ecf\u505a\u5b8c#\u4e86|\u6211\u4eec\u6628\u5929\u8ba8\u8bba\u4e86#|\u4e0a\u5468\u5c31\u5b8c\u6210\u4e86#",
		"\u65e5\u8bed\u5355\u8bcd\u590d\u4e60|\u7167\u7247\u62a0\u56fe|\u5f55\u97f3\u8f6c\u5199|\u8d26\u672c\u6574\u7406|\u62a5\u9500|\u8bb0\u8d26")
	expand(app, plain, "open # for the team|can you launch # now|use # to plan the weekend",
		"my calendar|travel notes|the maps app|my journal|my planner")
	expand(app, plain, "can you log #|log # for me|please record # in my expenses",
		"a parking receipt|my last payment|this purchase|a meal receipt")
	expand(memory, plain, "\u6211\u4e4b\u524d\u7ed9#\u5206\u5230\u54ea\u4e00\u7c7b\u4e86|\u8fd8\u8bb0\u5f97\u6211\u628a#\u653e\u5728\u54ea\u91cc\u5417|\u6211\u7684#\u5c5e\u4e8e\u54ea\u79cd\u7c7b\u522b",
		"\u901a\u52e4\u8d39|\u5dee\u65c5\u8d39|\u9910\u8d39|\u529e\u516c\u7528\u54c1|\u56fe\u4e66")
	expand(app, plain, "\u6211\u73b0\u5728\u60f3\u8981#|\u6211\u51c6\u5907#|\u9700\u8981\u5e2e\u6211#|\u6211\u8981#\u53ef\u4ee5\u5417",
		"\u8bb0\u8d26|\u8bb0\u4e00\u7b14\u652f\u51fa|\u8ba1\u7b97\u6298\u6263|\u6253\u5f00\u8bb0\u8d26\u672c|\u6dfb\u52a0\u6536\u636e|\u590d\u4e60\u65e5\u8bed")
	// Cover descriptions of an existing result as well as direct requests
	// for that result. A file type or a visual property isn't an action.
	expand(nil, plain, "the logo has #|this icon already has #|the poster had #|their image uses #|that file contains #",
		"a transparent background|a photo|a scanned receipt|an illustration|a picture of the product")
	expand(skill, plain, "I need a transcript of #|can I get a transcript of #|transcribe # for our team",
		"a conference call|yesterday's talk|a voice note|the recorded interview|the last call")
	expand(skill, plain, "check my documents for #|look through my files for #|find # in my notes|search the local files for #",
		"a quote|the parking policy|my lease|the travel itinerary|a notice|the deadline in my agreement|the terms of the contract")
	expand(memory, plain, "\u6211\u901a\u5e38#\u4f1a\u600e\u4e48\u9009|\u6211\u559d#\u4e00\u822c\u559c\u6b22\u52a0\u4ec0\u4e48|\u6211\u7684#\u4e00\u822c\u662f\u4ec0\u4e48\u53e3\u5473",
		"\u7ea2\u8336|\u5496\u5561|\u725b\u5976|\u62ff\u94c1|\u65e9\u9910")
	expand(app, plain, "test me on #|practice # with me|review # again|help me study #",
		"Japanese verbs|vocabulary cards|the words from my last lesson|my study deck")
	expand(skill, plain, "look in the library for details about #|check my local files for information about #|search my documents for references to #",
		"repairs|renewal|housing|refunds|products")
	expand(app, plain, "please calculate the price of #|work out the combined cost of #|compare the cost of #",
		"several tickets|two plans|five years of rent|the next three flights")
	// Interleave categories to avoid an end-of-epoch bias toward abstention.
	rng := rand.New(rand.NewPCG(15, 73))
	rng.Shuffle(len(out), func(i, j int) { out[i], out[j] = out[j], out[i] })
	return out
}
