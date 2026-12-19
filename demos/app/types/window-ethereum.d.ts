// The EIP-1193 provider that browser wallet extensions inject as
// window.ethereum. Legacy wallet sign-in code feature-detects it; demOS does
// not depend on any wallet library. (This was previously supplied by wagmi's
// global types, removed with the unused wallet stack.)
interface DemosInjectedEthereumProvider {
  request(args: { method: string; params?: unknown[] | Record<string, unknown> }): Promise<any>;
  on?(event: string, listener: (...args: any[]) => void): void;
  removeListener?(event: string, listener: (...args: any[]) => void): void;
}

interface Window {
  ethereum?: DemosInjectedEthereumProvider;
}
