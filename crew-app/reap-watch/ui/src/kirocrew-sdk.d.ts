// The dashboard serves @kirocrew/app-sdk at runtime (import map), so it is not on npm.
// Only the names this page uses are declared.
declare module '@kirocrew/app-sdk' {
  export interface AppApi {
    get<T = unknown>(path: string, init?: RequestInit): Promise<T>
    post<T = unknown>(path: string, body?: unknown, init?: RequestInit): Promise<T>
    del<T = unknown>(path: string, init?: RequestInit): Promise<T>
  }
  export function useAppApi(): AppApi
}
