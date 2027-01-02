package appruntime

import (
	"bytes"
	"encoding/binary"
	"errors"
	"math"
	"slices"
)

// Local declarations are run-length encoded. Bound their expanded count and
// the total number of section entries across every module in the package.
const (
	maxWasmFunctionLocals = 50_000
	maxWasmPackageLocals  = 1 << 20
	maxWasmSectionEntries = 1 << 19
)

type wasmBudget struct {
	locals, entries uint64
}

// Walk section and function framing without allocating from module counts.
// The sandboxed browser validates instructions and types when compiling.
func (b *wasmBudget) checkModule(raw []byte) error {
	rest, ok := bytes.CutPrefix(raw, []byte("\x00asm\x01\x00\x00\x00"))
	if !ok {
		return errors.New("expected a version 1 module")
	}
	module := wasmBytes(rest)
	last := -1
	var functions, bodies uint64
	for len(module) > 0 {
		id := module[0]
		module = module[1:]
		section, ok := module.block()
		if !ok {
			return errors.New("invalid section length")
		}
		if id == 0 { // Custom sections may appear anywhere.
			if _, ok := section.block(); !ok {
				return errors.New("invalid custom section name")
			}
			continue
		}
		// Tag (13) follows memory. Data count (12) precedes code.
		rank := slices.Index([]byte{1, 2, 3, 4, 5, 13, 6, 7, 8, 9, 12, 10, 11}, id)
		if rank <= last {
			return errors.New("unknown, duplicate or out-of-order section")
		}
		last = rank
		count, ok := section.u32()
		if id == 8 || id == 12 { // Start and data count contain a single integer.
			if !ok || len(section) != 0 {
				return errors.New("invalid scalar section")
			}
			continue
		}
		if !ok || count > uint64(len(section)) || (count == 0 && len(section) != 0) {
			return errors.New("invalid section entry count")
		}
		b.entries += count
		if b.entries > maxWasmSectionEntries {
			return errors.New("too many WebAssembly section entries in package")
		}
		if id == 3 {
			functions = count
		}
		if id != 10 { // code section
			continue
		}
		bodies = count
		for range count {
			body, ok := section.block()
			if !ok {
				return errors.New("invalid function body length")
			}
			if err := b.checkLocals(body); err != nil {
				return err
			}
		}
		if len(section) != 0 {
			return errors.New("trailing bytes in code section")
		}
	}
	if functions != bodies {
		return errors.New("function and code counts differ")
	}
	return nil
}

func (b *wasmBudget) checkLocals(body wasmBytes) error {
	groups, ok := body.u32()
	if !ok || groups > uint64(len(body)/2) {
		return errors.New("invalid local declaration count")
	}
	var locals uint64
	for range groups {
		n, ok := body.u32()
		if !ok || len(body) == 0 {
			return errors.New("invalid local declaration")
		}
		locals += n
		b.locals += n
		if locals > maxWasmFunctionLocals || b.locals > maxWasmPackageLocals {
			return errors.New("too many WebAssembly locals")
		}
		kind := body[0]
		body = body[1:]
		if kind == 0x63 || kind == 0x64 {
			// Both explicit reference types include a signed LEB33 heap type.
			// Skip its encoding without interpreting its sign.
			_, width := binary.Uvarint(body)
			if width < 1 || width > 5 {
				return errors.New("invalid local reference type")
			}
			body = body[width:]
		}
	}
	if len(body) == 0 || body[len(body)-1] != 0x0b {
		return errors.New("function body lacks an end marker")
	}
	return nil
}

// Read bounded unsigned LEB128 values and length-delimited slices in place.
type wasmBytes []byte

func (r *wasmBytes) u32() (uint64, bool) {
	n, width := binary.Uvarint(*r)
	if width < 1 || width > 5 || n > math.MaxUint32 {
		return 0, false
	}
	*r = (*r)[width:]
	return n, true
}

func (r *wasmBytes) block() (wasmBytes, bool) {
	n, ok := r.u32()
	if !ok || n > uint64(len(*r)) {
		return nil, false
	}
	part := (*r)[:n]
	*r = (*r)[n:]
	return part, true
}
