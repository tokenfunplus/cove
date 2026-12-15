//go:build darwin && cgo

package phoneidentity

import (
	"errors"

	keychain "github.com/keybase/go-keychain"
)

const (
	service = "io.github.tokenfunplus.cove.phone-https"
	account = "local-server"
)

type systemKeychain struct{}

func query() keychain.Item {
	item := keychain.NewItem()
	item.SetSecClass(keychain.SecClassGenericPassword)
	item.SetService(service)
	item.SetAccount(account)
	item.SetSynchronizable(keychain.SynchronizableNo)
	return item
}

func (systemKeychain) read() ([]byte, error) {
	q := query()
	q.SetReturnData(true)
	q.SetMatchLimit(keychain.MatchLimitOne)
	rows, err := keychain.QueryItem(q)
	if errors.Is(err, keychain.ErrorItemNotFound) {
		return nil, nil
	}
	if err != nil || len(rows) == 0 {
		return nil, err
	}
	if len(rows) != 1 || rows[0].Data == nil {
		return nil, errors.New("invalid phone HTTPS Keychain entry")
	}
	return rows[0].Data, nil
}

func (systemKeychain) write(data []byte, replace bool) error {
	if replace {
		update := keychain.NewItem()
		update.SetData(data)
		update.SetAccessible(keychain.AccessibleWhenUnlockedThisDeviceOnly)
		return keychain.UpdateItem(query(), update)
	}
	item := keychain.NewGenericPassword(service, account, "Cove Phone HTTPS", data, "")
	item.SetSynchronizable(keychain.SynchronizableNo)
	item.SetAccessible(keychain.AccessibleWhenUnlockedThisDeviceOnly)
	return keychain.AddItem(item)
}
