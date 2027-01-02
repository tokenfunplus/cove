package main

import (
	"context"
	"errors"
	"flag"
	"fmt"
	"github.com/tokenfunplus/cove/services/local-service/internal/appruntime"
	"github.com/tokenfunplus/cove/services/local-service/internal/vault"
	"net"
	"net/http"
	"os"
	"os/signal"
	"path/filepath"
	"sync"
	"syscall"
	"time"

	"github.com/tokenfunplus/cove/services/local-service/internal/api"
	"github.com/tokenfunplus/cove/services/local-service/internal/chat"
	"github.com/tokenfunplus/cove/services/local-service/internal/credentials"
	"github.com/tokenfunplus/cove/services/local-service/internal/documents"
	"github.com/tokenfunplus/cove/services/local-service/internal/downloadnetwork"
	"github.com/tokenfunplus/cove/services/local-service/internal/intentupdate"
	"github.com/tokenfunplus/cove/services/local-service/internal/library"
	"github.com/tokenfunplus/cove/services/local-service/internal/localmodels"
	"github.com/tokenfunplus/cove/services/local-service/internal/localsecurity"
	"github.com/tokenfunplus/cove/services/local-service/internal/persistence"
	"github.com/tokenfunplus/cove/services/local-service/internal/phonepeer"
	"github.com/tokenfunplus/cove/services/local-service/internal/provider"
	"github.com/tokenfunplus/cove/services/local-service/internal/providerconfig"
	localruntime "github.com/tokenfunplus/cove/services/local-service/internal/runtime"
	"github.com/tokenfunplus/cove/services/local-service/internal/searchworker"
	"github.com/tokenfunplus/cove/services/local-service/internal/speech"
	"github.com/tokenfunplus/cove/services/local-service/internal/studio"
	"github.com/tokenfunplus/cove/services/local-service/internal/websearch"
)

func main() {
	if len(os.Args) == 2 && os.Args[1] == "--phone-peer" {
		if phonepeer.Run(os.Stdin, os.Stdout) != nil {
			os.Exit(1)
		}
		return
	}
	if len(os.Args) == 2 && os.Args[1] == "--extract-pdf" {
		if err := documents.RunWorker(os.Stdin, os.Stdout); err != nil {
			os.Exit(1)
		}
		return
	}
	if err := run(); err != nil {
		fmt.Fprintln(os.Stderr, "cove-local-service:", err)
		os.Exit(1)
	}
}

func run() error {
	defaultListener := localruntime.DefaultListenerConfig()
	var preferredPort int
	var recoveryStart int
	var recoveryEnd int
	var controlToken string
	var insecureFileSecretStore bool
	var dataDirectory string
	flag.IntVar(&preferredPort, "port", defaultListener.PreferredPort, "preferred loopback port")
	flag.IntVar(&recoveryStart, "port-range-start", defaultListener.RecoveryStart, "first port used after a conflict")
	flag.IntVar(&recoveryEnd, "port-range-end", defaultListener.RecoveryEnd, "last port used after a conflict")
	flag.StringVar(&controlToken, "control-token", "", "Launcher-only control token")
	flag.BoolVar(&insecureFileSecretStore, "insecure-file-secret-store", false, "store Provider Keys in an owner-only test file instead of macOS Keychain")
	flag.StringVar(&dataDirectory, "data-dir", os.Getenv("COVE_DATA_DIR"), "application data directory (defaults to ~/Library/Application Support/cove)")
	protect := flag.Bool("protect-data", false, "move stopped-service databases to an encrypted macOS volume and exit")
	backup := flag.Bool("backup", false, "create a local backup while the service is stopped")
	listBackups := flag.Bool("list-backups", false, "list local backup metadata while the service is stopped")
	restoreBackup := flag.String("restore-backup", "", "verify and restore a local backup ID while the service is stopped")
	flag.Parse()
	applicationDataDirectory, err := applicationDataDirectoryPath(dataDirectory)
	if err != nil {
		return err
	}
	if *backup || *listBackups || *restoreBackup != "" {
		if *protect || controlToken != "" || (*backup && *listBackups) || (*restoreBackup != "" && (*backup || *listBackups)) {
			return errors.New("run one offline backup command at a time")
		}
		return runBackupCommand(applicationDataDirectory, *listBackups, *restoreBackup, os.Stdout)
	}
	if *protect {
		if insecureFileSecretStore {
			return errors.New("data protection requires Keychain")
		}
		v, e := vault.Open(applicationDataDirectory, true)
		if e != nil {
			return e
		}
		return v.Close()
	}
	if controlToken == "" {
		return errors.New("--control-token is required")
	}

	security := localsecurity.New(nil, nil)
	launchToken, err := security.MintLaunchToken()
	if err != nil {
		return err
	}
	listener, err := localruntime.Listen(localruntime.ListenerConfig{
		PreferredPort: preferredPort,
		RecoveryStart: recoveryStart,
		RecoveryEnd:   recoveryEnd,
	})
	if err != nil {
		return err
	}
	defer listener.Close()

	var shutdownOnce sync.Once
	httpServer := &http.Server{
		ReadHeaderTimeout: 5 * time.Second,
		IdleTimeout:       30 * time.Second,
	}
	volume, err := vault.Open(applicationDataDirectory, false)
	if err != nil {
		return err
	}
	defer func() {
		if e := volume.Close(); e != nil {
			fmt.Fprintln(os.Stderr, "Cove volume detach failed", e)
		}
	}()
	backups := persistence.BackupStore{Directory: volume.Directory}
	if err := backups.Prepare(appruntime.HostVersion(), announceUpgradeBackup); err != nil {
		return errors.New("could not prepare the local backup. Check free space and access to the Cove data folder")
	}
	storePath := filepath.Join(volume.Directory, "cove.sqlite")
	store, err := persistence.OpenSQLite(storePath)
	if err != nil {
		return err
	}
	defer store.Close()
	if err := store.PruneAppHistory(context.Background()); err != nil {
		return err
	}
	if err := store.RecoverAppTasks(context.Background()); err != nil {
		return err
	}
	if err := store.RecoverInterruptedGenerations(context.Background()); err != nil {
		return err
	}
	keychain := credentials.NewKeychainStore("io.github.tokenfunplus.cove.provider")
	var secretStore credentials.SecretStore = keychain
	if !insecureFileSecretStore {
		stop := keychain.WatchLock()
		defer stop()
		defer keychain.ClearCache()
	}
	if insecureFileSecretStore {
		fmt.Fprintln(os.Stderr, "WARNING: insecure test mode stores Provider Keys as plaintext in the application data directory.")
		secretStore = credentials.NewFileStore(filepath.Join(applicationDataDirectory, "insecure-test-provider-secrets.json"))
	}
	providerSetup := providerconfig.NewService(store, secretStore, nil)
	executable, err := os.Executable()
	if err != nil {
		return err
	}
	chatDownload, err := localmodels.Lookup(localmodels.ChatID)
	if err != nil {
		return err
	}
	network := downloadnetwork.New(persistence.DownloadNetworkFile{Root: applicationDataDirectory}, []downloadnetwork.Target{
		{Name: "Hugging Face · chat models", URL: chatDownload.URL},
		{Name: "GitHub · speech models", URL: speech.Registry[0].Artifacts[0].URL},
	})
	localModels := localmodels.New(applicationDataDirectory, localmodels.DefaultRuntime(executable))
	defer localModels.Close()
	localModels.SetDownloadNetwork(network)
	providerSetup.SetLocalProvider(localModels)
	browserStore, runtimeTasks, appStartupErr := openBrowserAppStores(store, volume.Directory)
	var chatStore persistence.ChatStore = store
	if appStartupErr != nil {
		fmt.Fprintln(os.Stderr, "Mini Apps could not start. App files have been preserved; ordinary Chat remains available.")
	} else {
		defer browserStore.Close()
		defer runtimeTasks.CloseTasks()
		chatStore = runtimeTasks
	}
	privacy, err := chat.OpenPrivacy(volume.Directory)
	if err != nil {
		return err
	}
	chatService := chat.NewServiceWithSettings(chatStore, providerSetup, localmodels.RoutedProvider{Local: localModels, Remote: provider.NewHTTPAdapter(nil)}, store)
	searchExecutable := filepath.Join(filepath.Dir(executable), "cove-search")
	vectors := &searchworker.Vector{Executable: searchExecutable}
	defer vectors.Close()
	defer chatService.ShutdownTransient()
	defer chatService.ShutdownGenerations()
	chatService.SetLocalModels(localModels, store, searchworker.New(searchExecutable), vectors)
	chatService.SetWebSourceNetwork(network)
	speechDirectory := os.Getenv("COVE_SPEECH_RUNTIME")
	if speechDirectory == "" {
		speechDirectory = speech.RuntimeDirectory(executable)
	}
	localModels.SetProcessingRuntime(speechDirectory)
	chatService.SetPrivacy(privacy)
	localSpeech := speech.New(applicationDataDirectory, speechDirectory, store)
	defer localSpeech.Close()
	localSpeech.SetDownloadNetwork(network)
	localSpeech.SetCloudCredentials(secretStore)
	chatService.SetSpeech(localSpeech)
	searchService := websearch.NewService(store, secretStore, nil)
	chatService.SetWebSearchService(searchService)
	shutdownDone := make(chan struct{})
	shutdown := func() {
		shutdownOnce.Do(func() {
			go func() {
				defer close(shutdownDone)
				ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
				defer cancel()
				_ = httpServer.Shutdown(ctx)
			}()
		})
	}
	requestContext, cancelRequests := context.WithCancel(context.Background())
	go func() {
		ticker := time.NewTicker(time.Hour)
		defer ticker.Stop()
		for {
			select {
			case <-requestContext.Done():
				return
			case <-ticker.C:
				_ = store.PruneAppHistory(requestContext)
				if runtimeTasks != nil {
					_ = runtimeTasks.PruneRuntimeTasks(requestContext)
				}
			}
		}
	}()
	httpServer.BaseContext = func(net.Listener) context.Context { return requestContext }
	var handlers sync.WaitGroup
	var admission sync.Mutex
	closing := false
	defer func() {
		admission.Lock()
		closing = true
		admission.Unlock()
		cancelRequests()
		ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()
		_ = chatService.PauseDebatesForShutdown(ctx)
		shutdown()
		<-shutdownDone
		_ = httpServer.Close()
		handlers.Wait()
	}()
	chatService.SetDocumentParser(documents.ProcessParser(executable))
	var browserRuntime *appruntime.Service
	if appStartupErr == nil {
		browserRuntime = appruntime.New(browserStore, runtimeTasks, chatService, providerSetup)
	}
	intentUpdates := intentupdate.New(persistence.IntentModelFile{Root: applicationDataDirectory}, network, chatService.SetIntentModel)
	localAPI := api.NewServer(api.Config{
		Studio:          studio.New(store, searchworker.NewStudio(searchExecutable)),
		Library:         library.New(store, chatService),
		IntentUpdates:   intentUpdates,
		Privacy:         privacy,
		ClearKeyCache:   keychain.ClearCache,
		ExtensionGrants: persistence.ExtensionGrantFile{Root: applicationDataDirectory},
		ExtensionPort:   listener.Addr().(*net.TCPAddr).Port,
		BrowserApps:     browserRuntime, BrowserAppsUnavailable: appStartupErr != nil, SearchService: searchService, DownloadNetwork: network,
		Security:      security,
		ControlToken:  controlToken,
		Store:         store,
		Settings:      store,
		Chat:          chatService,
		ProviderSetup: providerSetup,
		NearAIProxy:   provider.NewNearAIProxy(providerSetup, nil),
		Shutdown:      shutdown,
	})
	handler := localAPI.Handler()
	defer localAPI.ClosePhoneAccess()
	httpServer.Handler = http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		admission.Lock()
		if closing {
			admission.Unlock()
			http.Error(w, "The Local Service is shutting down.", http.StatusServiceUnavailable)
			return
		}
		handlers.Add(1)
		admission.Unlock()
		defer handlers.Done()
		handler.ServeHTTP(w, r)
	})

	if err := backups.MarkReady(appruntime.HostVersion()); err != nil {
		return errors.New("could not finish recording the local upgrade")
	}
	if err := localruntime.WriteReadiness(os.Stdout, listener.Addr(), launchToken); err != nil {
		return err
	}

	interrupt := make(chan os.Signal, 1)
	signal.Notify(interrupt, os.Interrupt, syscall.SIGTERM)
	defer signal.Stop(interrupt)
	go func() {
		select {
		case <-interrupt:
			shutdown()
		case <-requestContext.Done():
		}
	}()

	if err := httpServer.Serve(listener); err != nil && !errors.Is(err, http.ErrServerClosed) {
		return fmt.Errorf("serve: %w", err)
	}
	return nil
}

func applicationDataDirectoryPath(configured string) (string, error) {
	if configured != "" {
		return filepath.Abs(configured)
	}
	home, err := os.UserHomeDir()
	if err != nil {
		return "", fmt.Errorf("resolve home directory: %w", err)
	}
	return filepath.Join(home, "Library", "Application Support", "cove"), nil
}
