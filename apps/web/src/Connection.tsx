import { ArrowRight, RefreshCw } from 'lucide-react';
import type { AccountState } from '../../../packages/adapters/app-server.ts';

export const accountMessage: Record<AccountState, string> = {
  idle: 'Ready to check the Codex account on this computer.', connected: 'Live Codex quota is connected.',
  signed_out: 'Codex is signed out on this computer.', other_account: 'Codex is using a different authentication method. Signing in with ChatGPT switches the account used by Codex on this device.',
  no_quota: 'Signed in to Codex. The provider did not return a quota window for this account.',
  missing_cli: 'The Codex helper could not be found. Install the current desktop release or add the Codex CLI to your PATH.',
  unavailable: 'The Codex account service did not respond. Check your connection and retry.',
  signing_in: 'Finish signing in in your browser. This dashboard will update automatically.',
  login_failed: 'Sign-in did not finish. You can start again.',
};

export type ConnectionProps = {
  connected: boolean; busy: boolean; accountEnabled: boolean; accountState: AccountState; loginUrl: string | null;
  onConnect: () => void; onLogin: () => void; onCancelLogin: () => void; onRetry: () => void;
};

export function Connection({ connected, busy, accountEnabled, accountState, loginUrl, onConnect, onLogin, onCancelLogin, onRetry }: ConnectionProps) {
  return <div className="codex-connection">
    {!connected && <><p className="helper">Connect to read usage, conversation names, and requests on this device for automatic tips. Codex checks your account quota. Prompts stay here.</p>
      <button className="button primary" type="button" onClick={onConnect}>Connect Codex <ArrowRight size={14}/></button></>}
    {accountEnabled && <><p className="helper" role="status">{busy && accountState === 'idle' ? 'Checking your Codex account…' : accountMessage[accountState]}</p>
      {(accountState === 'signed_out' || accountState === 'other_account' || accountState === 'login_failed') && <button className="button secondary" type="button" onClick={onLogin}>Sign in with ChatGPT <ArrowRight size={14}/></button>}
      {accountState === 'signing_in' && <div className="import-actions">{loginUrl && <a className="text-button" href={loginUrl} target="_blank" rel="noreferrer">Continue in browser</a>}
        <button className="text-button" type="button" onClick={onCancelLogin}>Cancel sign-in</button></div>}
      {['missing_cli', 'unavailable', 'no_quota', 'other_account'].includes(accountState) && <button className="text-button" type="button" onClick={onRetry} disabled={busy}><RefreshCw size={14}/> Retry account check</button>}
    </>}
  </div>;
}
