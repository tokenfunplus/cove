package appruntime

import (
	"strings"
	"testing"
)

func TestInertPackageExamples(t *testing.T) {
	makeFile := func(s string) []byte { return []byte(`{"examples":[{"title":"Title","text":"` + s + `"}]}`) }
	if examples := sampleExamples(makeFile("<img>")); len(examples) != 1 || examples[0].Text != "<img>" {
		t.Fatal("sample text must remain plain")
	}
	for _, invalid := range [][]byte{
		nil, []byte("other data"), makeFile(" "), makeFile(strings.Repeat("x", 801)),
		makeFile(`\u202e`), makeFile(`\u0000`), makeFile("\xff"), makeFile(strings.Repeat("x", 16384)),
		[]byte(`{"examples":[{"title":"Example","text":"Hi","code":"evil()"}]}`),
	} {
		if sampleExamples(invalid) != nil {
			t.Error("invalid examples should be ignored")
		}
	}
}
