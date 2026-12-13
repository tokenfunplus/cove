//go:build darwin && cgo

package chat

/*
#cgo LDFLAGS: -framework Foundation -framework NaturalLanguage
#include <stdlib.h>
void coveAppMatches(const char *text, const char *panels, double *distances, int count);
*/
import "C"
import (
	"encoding/json"
	"unsafe"
)

func panelDistances(text string, panels [][]string) []float64 {
	raw, _ := json.Marshal(panels)
	groups := C.CString(string(raw))
	defer C.free(unsafe.Pointer(groups))
	value := C.CString(text)
	defer C.free(unsafe.Pointer(value))
	distances := make([]float64, len(panels))
	for i := range distances {
		distances[i] = -1
	}
	C.coveAppMatches(value, groups, (*C.double)(unsafe.Pointer(&distances[0])), C.int(len(distances)))
	return distances
}
