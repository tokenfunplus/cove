import { QueryClient, type QueryClientConfig } from "@tanstack/react-query";

export function createLocalServiceQueryClient(config: QueryClientConfig = {}) {
  // Every query and command targets the loopback Local Service. Browser internet
  // reachability does not determine whether that service can accept a request.
  const client = new QueryClient({
    ...config,
    defaultOptions: {
      ...config.defaultOptions,
      queries: {
        ...config.defaultOptions?.queries,
        networkMode: "always",
      },
      mutations: {
        ...config.defaultOptions?.mutations,
        networkMode: "always",
      },
    },
  });
  // Do not retain every transcript visited during rapid sidebar navigation.
  // Explicitly windowed history pages already opt into immediate disposal.
  client.setQueryDefaults(["conversations", "detail"], { gcTime: 30_000 });
  return client;
}
