import React, { useState } from 'react';
import { CheckCircle2, KeyRound, Link2, Loader2, Lock, Moon, Plus, Sun, Trash2 } from 'lucide-react';
import {
  encryptCredentialServer,
  removeIntegration,
  removeSecureCredential,
  saveIntegration,
  saveSecureCredential,
  testCdpConnectionServer,
  updateUserProfile,
} from '../lib/flowDb';
import type { IntegrationRecord, SecureCredentialRecord, StudentRecord, UserProfile } from '../types/flow';

interface SettingsViewProps {
  uid: string;
  userProfile: UserProfile | null;
  students: StudentRecord[];
  credentials: SecureCredentialRecord[];
  theme: 'light' | 'dark';
  onThemeChange: (theme: 'light' | 'dark') => void;
  onRefresh: () => Promise<void>;
  onNotify: (msg: string, tone?: 'info' | 'success' | 'error') => void;
}

export function SettingsView({
  uid,
  userProfile,
  students,
  credentials,
  theme,
  onThemeChange,
  onRefresh,
  onNotify,
}: SettingsViewProps) {
  const [organization, setOrganization] = useState(userProfile?.organization || 'University ICT Centre');
  const [autonomyMode, setAutonomyMode] = useState<UserProfile['autonomyMode']>(userProfile?.autonomyMode || 'balanced');
  const [domainsText, setDomainsText] = useState((userProfile?.allowedDomains || []).join(', '));
  const [savingPrefs, setSavingPrefs] = useState(false);

  // Encrypted credential form
  const [credLabel, setCredLabel] = useState('');
  const [credDomain, setCredDomain] = useState('');
  const [credUsername, setCredUsername] = useState('');
  const [credPassword, setCredPassword] = useState('');
  const [credStudentId, setCredStudentId] = useState('');
  const [savingCred, setSavingCred] = useState(false);

  const handleSavePreferences = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingPrefs(true);
    try {
      const domains = domainsText
        .split(',')
        .map((d) => d.trim())
        .filter(Boolean);
      await updateUserProfile(uid, {
        organization,
        autonomyMode,
        theme,
        allowedDomains: domains,
      });
      await onRefresh();
      onNotify('Workspace settings saved.', 'success');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to save settings.', 'error');
    } finally {
      setSavingPrefs(false);
    }
  };

  const handleAddCredential = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!credLabel.trim() || !credDomain.trim() || !credUsername.trim() || !credPassword) {
      onNotify('Please complete all credential fields.', 'error');
      return;
    }
    setSavingCred(true);
    try {
      const encrypted = await encryptCredentialServer(credPassword);
      await saveSecureCredential(uid, {
        studentId: credStudentId || undefined,
        label: credLabel.trim(),
        portalDomain: credDomain.trim(),
        username: credUsername.trim(),
        encryptedSecret: encrypted.encryptedSecret,
        iv: encrypted.iv,
        authTag: encrypted.authTag,
      });
      setCredLabel('');
      setCredDomain('');
      setCredUsername('');
      setCredPassword('');
      setCredStudentId('');
      await onRefresh();
      onNotify('Portal credential encrypted (AES-256-GCM) and saved securely.', 'success');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to store credential.', 'error');
    } finally {
      setSavingCred(false);
    }
  };

  return (
    <div className="p-6 max-w-5xl mx-auto space-y-8">
      <div>
        <h1 className="text-2xl font-bold text-slate-900 dark:text-white tracking-tight">Settings &amp; Security</h1>
        <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
          Manage AI autonomy gates, workspace appearance, authorized domain allowlists, and AES-256-GCM encrypted portal logins.
        </p>
      </div>

      {/* Workspace Preferences & Autonomy */}
      <form
        onSubmit={handleSavePreferences}
        className="bg-white dark:bg-[#0F1B33] border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-5"
      >
        <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-white">Workspace &amp; AI Autonomy</h2>
          <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg">
            <button
              type="button"
              onClick={() => onThemeChange('light')}
              className={`inline-flex items-center gap-1.5 px-3 py-1 text-xs font-medium rounded-md transition-colors ${
                theme === 'light' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              <Sun className="w-3.5 h-3.5" />
              Light
            </button>
            <button
              type="button"
              onClick={() => onThemeChange('dark')}
              className={`inline-flex items-center gap-1.5 px-3 py-1 text-xs font-medium rounded-md transition-colors ${
                theme === 'dark' ? 'bg-[#091122] text-white shadow-sm' : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              <Moon className="w-3.5 h-3.5" />
              Dark Navy
            </button>
          </div>
        </div>

        <div className="grid sm:grid-cols-2 gap-4 text-xs">
          <label className="space-y-1.5">
            <span className="font-medium text-slate-700 dark:text-slate-300">Institution / Centre Name</span>
            <input
              type="text"
              value={organization}
              onChange={(e) => setOrganization(e.target.value)}
              className="w-full px-3 py-2 bg-slate-50 dark:bg-[#0B1529] border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100"
            />
          </label>

          <label className="space-y-1.5">
            <span className="font-medium text-slate-700 dark:text-slate-300">Approval &amp; Autonomy Mode</span>
            <select
              value={autonomyMode}
              onChange={(e) => setAutonomyMode(e.target.value as UserProfile['autonomyMode'])}
              className="w-full px-3 py-2 bg-slate-50 dark:bg-[#0B1529] border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100"
            >
              <option value="balanced">Balanced (Pause for missing info, conflicts &amp; final submit)</option>
              <option value="supervised">Supervised (Confirm before each major workflow stage)</option>
              <option value="strict">Strict (Review before every form fill and navigation)</option>
            </select>
          </label>

          <label className="sm:col-span-2 space-y-1.5">
            <span className="font-medium text-slate-700 dark:text-slate-300">
              Authorized External Domains Allowlist (optional, comma-separated — leave blank to allow any public HTTPS website)
            </span>
            <input
              type="text"
              value={domainsText}
              onChange={(e) => setDomainsText(e.target.value)}
              placeholder="e.g. efacility.jamb.gov.ng, portal.unilag.edu.ng, eportal.oauife.edu.ng"
              className="w-full px-3 py-2 font-mono bg-slate-50 dark:bg-[#0B1529] border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100"
            />
          </label>
        </div>

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={savingPrefs}
            className="px-4 py-2 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-lg disabled:opacity-50"
          >
            {savingPrefs ? 'Saving...' : 'Save Preferences'}
          </button>
        </div>
      </form>

      {/* AES-256-GCM Encrypted Portal Credentials Vault */}
      <div className="bg-white dark:bg-[#0F1B33] border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-5">
        <div className="flex items-start gap-2.5 border-b border-slate-200 dark:border-slate-800 pb-3">
          <Lock className="w-4 h-4 text-blue-600 mt-0.5 shrink-0" />
          <div>
            <h2 className="text-sm font-semibold text-slate-900 dark:text-white">Encrypted Portal Credentials Vault</h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Passwords are encrypted on the server with AES-256-GCM before storage and injected directly by Playwright—never printed to chat or logs.
            </p>
          </div>
        </div>

        <form onSubmit={handleAddCredential} className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
          <input
            type="text"
            placeholder="Label (e.g. University Admissions Portal)"
            value={credLabel}
            onChange={(e) => setCredLabel(e.target.value)}
            className="px-3 py-2 bg-slate-50 dark:bg-[#0B1529] border border-slate-200 dark:border-slate-700 rounded-lg"
          />
          <input
            type="text"
            placeholder="Portal domain (e.g. portal.unilag.edu.ng)"
            value={credDomain}
            onChange={(e) => setCredDomain(e.target.value)}
            className="px-3 py-2 font-mono bg-slate-50 dark:bg-[#0B1529] border border-slate-200 dark:border-slate-700 rounded-lg"
          />
          <select
            value={credStudentId}
            onChange={(e) => setCredStudentId(e.target.value)}
            className="px-3 py-2 bg-slate-50 dark:bg-[#0B1529] border border-slate-200 dark:border-slate-700 rounded-lg"
          >
            <option value="">Link to Student (Optional)</option>
            {students.map((s) => (
              <option key={s.id} value={s.id}>
                {s.fullName}
              </option>
            ))}
          </select>
          <input
            type="text"
            placeholder="Username / App Ref"
            value={credUsername}
            onChange={(e) => setCredUsername(e.target.value)}
            className="px-3 py-2 bg-slate-50 dark:bg-[#0B1529] border border-slate-200 dark:border-slate-700 rounded-lg"
          />
          <input
            type="password"
            placeholder="Portal Password"
            value={credPassword}
            onChange={(e) => setCredPassword(e.target.value)}
            className="px-3 py-2 bg-slate-50 dark:bg-[#0B1529] border border-slate-200 dark:border-slate-700 rounded-lg"
          />
          <button
            type="submit"
            disabled={savingCred}
            className="inline-flex items-center justify-center gap-1.5 px-4 py-2 font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-lg disabled:opacity-50"
          >
            <KeyRound className="w-3.5 h-3.5" />
            {savingCred ? 'Encrypting...' : 'Encrypt & Save'}
          </button>
        </form>

        <div className="divide-y divide-slate-100 dark:divide-slate-800 border-t border-slate-200 dark:border-slate-800 pt-2">
          {credentials.length === 0 ? (
            <p className="text-xs text-slate-400 py-3">No saved credentials yet.</p>
          ) : (
            credentials.map((c) => (
              <div key={c.id} className="py-2.5 flex items-center justify-between gap-3 text-xs">
                <div>
                  <div className="font-medium text-slate-900 dark:text-white">{c.label}</div>
                  <div className="text-slate-500 font-mono text-[11px]">
                    {c.portalDomain} · {c.username} · AES-256-GCM Encrypted
                  </div>
                </div>
                <button
                  type="button"
                  onClick={async () => {
                    await removeSecureCredential(c.id);
                    await onRefresh();
                    onNotify('Credential removed.', 'info');
                  }}
                  className="p-1.5 text-slate-400 hover:text-red-600 rounded-lg"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}

interface IntegrationsViewProps {
  uid: string;
  integrations: IntegrationRecord[];
  onRefresh: () => Promise<void>;
  onNotify: (msg: string, tone?: 'info' | 'success' | 'error') => void;
}

export function IntegrationsView({ uid, integrations, onRefresh, onNotify }: IntegrationsViewProps) {
  const [name, setName] = useState('');
  const [type, setType] = useState<IntegrationRecord['type']>('remote_cdp');
  const [endpointUrl, setEndpointUrl] = useState('');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [testingId, setTestingId] = useState<string | null>(null);

  const handleTestCdp = async (url: string, key: string) => {
    if (!url.trim()) {
      onNotify('Enter a Chrome CDP endpoint URL to test.', 'error');
      return;
    }
    setTestingId(key);
    try {
      const res = await testCdpConnectionServer(url.trim());
      onNotify(`Connected to Chrome CDP successfully (${res.version}).`, 'success');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'CDP connection test failed.', 'error');
    } finally {
      setTestingId(null);
    }
  };

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !endpointUrl.trim()) {
      onNotify('Provide an integration name and endpoint URL.', 'error');
      return;
    }
    setSaving(true);
    try {
      await saveIntegration(uid, {
        name: name.trim(),
        type,
        endpointUrl: endpointUrl.trim(),
        enabled: true,
        notes: notes.trim() || undefined,
      });
      setName('');
      setEndpointUrl('');
      setNotes('');
      await onRefresh();
      onNotify('Integration saved and available in Live Browser.', 'success');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to save integration.', 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="p-6 max-w-5xl mx-auto space-y-8">
      <div>
        <h1 className="text-2xl font-bold text-slate-900 dark:text-white tracking-tight">Browser Engines &amp; Integrations</h1>
        <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
          Run live university portals on the built-in Cloud Chromium engine or connect an external/tunneled Chrome CDP browser.
        </p>
      </div>

      {/* Live Browser Runtimes */}
      <div className="grid md:grid-cols-2 gap-4">
        <div className="bg-white dark:bg-[#0F1B33] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-sm font-semibold text-slate-900 dark:text-white">Built-in Cloud Chromium Engine</span>
            <span className="text-xs font-medium text-emerald-700 dark:text-emerald-400">Active · Default</span>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
            Ready right now with zero setup. Opens any public HTTPS university portal in an isolated Playwright browser context with real-time WebSocket streaming, OCR document extraction, passport resizing, and real PDF download capture.
          </p>
        </div>

        <div className="bg-white dark:bg-[#0F1B33] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-sm font-semibold text-slate-900 dark:text-white">Optional Chrome CDP Connector</span>
            <span className="text-xs font-medium text-blue-700 dark:text-blue-400">On Demand</span>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
            Use a remote browser service (such as Browserless or Browserbase) or expose your office Chrome via a secure HTTPS/WSS tunnel when a university portal requires an institutional IP, VPN, or existing browser cookies.
          </p>
        </div>
      </div>

      {/* Custom Connectors */}
      <div className="bg-white dark:bg-[#0F1B33] border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-5">
        <div className="flex items-center gap-2 border-b border-slate-200 dark:border-slate-800 pb-3">
          <Link2 className="w-4 h-4 text-blue-600" />
          <h2 className="text-sm font-semibold text-slate-900 dark:text-white">Chrome CDP &amp; Live University Portal Connectors</h2>
        </div>

        <form onSubmit={handleAdd} className="grid sm:grid-cols-2 gap-3 text-xs">
          <input
            type="text"
            placeholder="Connector Name (e.g. Office Chrome CDP or UNILAG Admissions)"
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="px-3 py-2 bg-slate-50 dark:bg-[#0B1529] border border-slate-200 dark:border-slate-700 rounded-lg"
          />
          <select
            value={type}
            onChange={(e) => setType(e.target.value as IntegrationRecord['type'])}
            className="px-3 py-2 bg-slate-50 dark:bg-[#0B1529] border border-slate-200 dark:border-slate-700 rounded-lg"
          >
            <option value="remote_cdp">Remote / Tunneled Chrome CDP (wss:// or https://)</option>
            <option value="university_portal">University Portal Bookmark (https://)</option>
            <option value="webhook">Notification Webhook</option>
            <option value="storage">External Storage Endpoint</option>
          </select>
          <input
            type="text"
            placeholder="Endpoint URL (e.g. wss://chrome.browserless.io?token=... or https://portal.university.edu)"
            value={endpointUrl}
            onChange={(e) => setEndpointUrl(e.target.value)}
            className="sm:col-span-2 px-3 py-2 font-mono bg-slate-50 dark:bg-[#0B1529] border border-slate-200 dark:border-slate-700 rounded-lg"
          />
          <input
            type="text"
            placeholder="Optional notes (e.g. Institutional VPN browser)"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            className="px-3 py-2 bg-slate-50 dark:bg-[#0B1529] border border-slate-200 dark:border-slate-700 rounded-lg"
          />
          <div className="flex items-center gap-2">
            {type === 'remote_cdp' && (
              <button
                type="button"
                disabled={testingId === 'draft' || !endpointUrl.trim()}
                onClick={() => void handleTestCdp(endpointUrl, 'draft')}
                className="inline-flex items-center justify-center gap-1.5 px-3 py-2 font-medium text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg whitespace-nowrap disabled:opacity-50"
              >
                {testingId === 'draft' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CheckCircle2 className="w-3.5 h-3.5" />}
                Test CDP
              </button>
            )}
            <button
              type="submit"
              disabled={saving}
              className="flex-1 inline-flex items-center justify-center gap-1.5 px-4 py-2 font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-lg whitespace-nowrap disabled:opacity-50"
            >
              <Plus className="w-3.5 h-3.5" />
              {saving ? 'Adding...' : 'Add Integration'}
            </button>
          </div>
        </form>

        <div className="divide-y divide-slate-100 dark:divide-slate-800 border-t border-slate-200 dark:border-slate-800 pt-2">
          {integrations.length === 0 ? (
            <p className="text-xs text-slate-400 py-3">
              No custom connectors added yet. Cloud Chromium is active by default for all public HTTPS websites.
            </p>
          ) : (
            integrations.map((intg) => (
              <div key={intg.id} className="py-3 flex items-center justify-between gap-3 text-xs">
                <div className="min-w-0">
                  <div className="font-medium text-slate-900 dark:text-white">{intg.name}</div>
                  <div className="font-mono text-[11px] text-slate-500 truncate">
                    {intg.type} · {intg.endpointUrl}
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  {intg.type === 'remote_cdp' && (
                    <button
                      type="button"
                      disabled={testingId === intg.id}
                      onClick={() => void handleTestCdp(intg.endpointUrl, intg.id)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-blue-700 dark:text-blue-400 bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-800 rounded-md hover:bg-blue-100 whitespace-nowrap disabled:opacity-50"
                    >
                      {testingId === intg.id ? <Loader2 className="w-3 h-3 animate-spin" /> : <CheckCircle2 className="w-3 h-3" />}
                      Test
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={async () => {
                      await removeIntegration(intg.id);
                      await onRefresh();
                      onNotify('Integration removed.', 'info');
                    }}
                    className="p-1.5 text-slate-400 hover:text-red-600 rounded-lg shrink-0"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
