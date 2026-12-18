import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import {
  Activity,
  Bot,
  FileStack,
  History,
  LayoutDashboard,
  Link2,
  Loader2,
  LogOut,
  Menu,
  MonitorPlay,
  Moon,
  Plus,
  Settings,
  Sun,
  Users,
  Workflow,
  X,
} from 'lucide-react';
import { AIWorkspace } from './components/AIWorkspace';
import { AuthScreen } from './components/AuthScreen';
import { DashboardView } from './components/DashboardView';
import { DocumentsView } from './components/DocumentsView';
import { ErrorBoundary } from './components/ErrorBoundary';
import { FilePreviewModal } from './components/FilePreviewModal';
import { ActivityLogsView, BrowserSessionsView } from './components/OperationsViews';
import { IntegrationsView, SettingsView } from './components/SettingsIntegrationsView';
import { StudentsView } from './components/StudentsView';
import { WorkflowsView } from './components/WorkflowsView';
import {
  auth,
  completeGoogleRedirectIfNeeded,
  formatAuthError,
  signOutUser,
  type FormattedAuthError,
} from './lib/firebase';
import {
  ensureUserProfile,
  listActivityLogs,
  listApprovals,
  listBrowserSessions,
  listConversations,
  listExtractedInfo,
  listGeneratedFiles,
  listIntegrations,
  listInvoices,
  listMessagesForConversation,
  listSecureCredentials,
  listStudents,
  listUploadedDocuments,
  listWorkflows,
  listWorkflowSteps,
  updateUserProfile,
} from './lib/flowDb';
import type {
  ActivityLogRecord,
  ApprovalRecord,
  BrowserSessionRecord,
  ConversationRecord,
  ExtractedInfoRecord,
  GeneratedFileRecord,
  IntegrationRecord,
  InvoiceRecord,
  MessageRecord,
  NavSection,
  SecureCredentialRecord,
  StudentRecord,
  UploadedDocumentRecord,
  UserProfile,
  WorkflowRecord,
  WorkflowStepRecord,
} from './types/flow';

interface ToastState {
  id: number;
  message: string;
  tone: 'info' | 'success' | 'error';
}

interface NavGroup {
  label: string;
  items: Array<{ id: NavSection; label: string; icon: React.ComponentType<{ className?: string }> }>;
}

const NAV_GROUPS: NavGroup[] = [
  {
    label: 'Workspace',
    items: [
      { id: 'workspace', label: 'AI Workspace', icon: Bot },
      { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
      { id: 'students', label: 'Students', icon: Users },
    ],
  },
  {
    label: 'Operations',
    items: [
      { id: 'active_workflows', label: 'Active Workflows', icon: Workflow },
      { id: 'workflow_history', label: 'Workflow History', icon: History },
      { id: 'documents', label: 'Documents', icon: FileStack },
      { id: 'browser_sessions', label: 'Browser Sessions', icon: MonitorPlay },
      { id: 'activity_logs', label: 'Activity Logs', icon: Activity },
    ],
  },
  {
    label: 'Configuration',
    items: [
      { id: 'integrations', label: 'Integrations', icon: Link2 },
      { id: 'settings', label: 'Settings', icon: Settings },
    ],
  },
];

const ALL_NAV_ITEMS = NAV_GROUPS.flatMap((g) => g.items);

function FlowLogoMark() {
  return (
    <svg width="26" height="26" viewBox="0 0 28 28" fill="none" aria-hidden="true">
      <rect width="28" height="28" rx="8" fill="#2563EB" />
      <path d="M7.5 9.5H20.5M7.5 14H16.5M7.5 18.5H13" stroke="white" strokeWidth="2.3" strokeLinecap="round" />
      <circle cx="19.5" cy="18.5" r="2.1" fill="#BFDBFE" />
    </svg>
  );
}

function getUserInitials(name?: string | null, email?: string | null): string {
  const source = (name || email || 'AD').trim();
  const parts = source.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  return source.slice(0, 2).toUpperCase();
}

function FlowApplication() {
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [redirectAuthError, setRedirectAuthError] = useState<FormattedAuthError | null>(null);

  const [section, setSection] = useState<NavSection>('workspace');
  const [theme, setTheme] = useState<'light' | 'dark'>('light');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [toast, setToast] = useState<ToastState | null>(null);
  const [previewFile, setPreviewFile] = useState<{
    fileName: string;
    mimeType: string;
    downloadUrl: string;
    sizeBytes?: number;
  } | null>(null);

  // Persistent Firestore collections
  const [userProfile, setUserProfile] = useState<UserProfile | null>(null);
  const [students, setStudents] = useState<StudentRecord[]>([]);
  const [conversations, setConversations] = useState<ConversationRecord[]>([]);
  const [messages, setMessages] = useState<MessageRecord[]>([]);
  const [workflows, setWorkflows] = useState<WorkflowRecord[]>([]);
  const [workflowSteps, setWorkflowSteps] = useState<WorkflowStepRecord[]>([]);
  const [browserSessions, setBrowserSessions] = useState<BrowserSessionRecord[]>([]);
  const [uploadedDocs, setUploadedDocs] = useState<UploadedDocumentRecord[]>([]);
  const [extractedInfos, setExtractedInfos] = useState<ExtractedInfoRecord[]>([]);
  const [generatedFiles, setGeneratedFiles] = useState<GeneratedFileRecord[]>([]);
  const [invoices, setInvoices] = useState<InvoiceRecord[]>([]);
  const [approvals, setApprovals] = useState<ApprovalRecord[]>([]);
  const [activityLogs, setActivityLogs] = useState<ActivityLogRecord[]>([]);
  const [integrations, setIntegrations] = useState<IntegrationRecord[]>([]);
  const [credentials, setCredentials] = useState<SecureCredentialRecord[]>([]);

  // Active workspace pointers
  const [activeConversationId, setActiveConversationId] = useState<string | null>(null);
  const [activeWorkflowId, setActiveWorkflowId] = useState<string | null>(null);
  const [activeStudentId, setActiveStudentId] = useState<string | null>(null);
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);
  const [selectedCdpUrl, setSelectedCdpUrl] = useState<string>('');

  const notify = useCallback((message: string, tone: 'info' | 'success' | 'error' = 'info') => {
    const id = Date.now();
    setToast({ id, message, tone });
    setTimeout(() => {
      setToast((prev) => (prev?.id === id ? null : prev));
    }, 4500);
  }, []);

  // Sync Tailwind v4 .dark class on <html>
  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark');
  }, [theme]);

  useEffect(() => {
    let active = true;
    completeGoogleRedirectIfNeeded().catch((err) => {
      if (active) setRedirectAuthError(formatAuthError(err));
    });
    const unsub = onAuthStateChanged(auth, (u) => {
      if (!active) return;
      setUser(u);
      setAuthReady(true);
    });
    return () => {
      active = false;
      unsub();
    };
  }, []);

  const refreshAllData = useCallback(
    async (uid: string, convOverride?: string | null) => {
      const [
        stu,
        convs,
        wfs,
        steps,
        sessions,
        uploads,
        extracted,
        genFiles,
        invs,
        aprs,
        logs,
        intgs,
        creds,
      ] = await Promise.all([
        listStudents(uid),
        listConversations(uid),
        listWorkflows(uid),
        listWorkflowSteps(uid),
        listBrowserSessions(uid),
        listUploadedDocuments(uid),
        listExtractedInfo(uid),
        listGeneratedFiles(uid),
        listInvoices(uid),
        listApprovals(uid),
        listActivityLogs(uid),
        listIntegrations(uid),
        listSecureCredentials(uid),
      ]);

      setStudents(stu);
      setConversations(convs);
      setWorkflows(wfs);
      setWorkflowSteps(steps);
      setBrowserSessions(sessions);
      setUploadedDocs(uploads);
      setExtractedInfos(extracted);
      setGeneratedFiles(genFiles);
      setInvoices(invs);
      setApprovals(aprs);
      setActivityLogs(logs);
      setIntegrations(intgs);
      setCredentials(creds);

      const targetConv = convOverride !== undefined ? convOverride : activeConversationId;
      if (targetConv) {
        const msgs = await listMessagesForConversation(uid, targetConv);
        setMessages(msgs);
      } else {
        setMessages([]);
      }
    },
    [activeConversationId]
  );

  useEffect(() => {
    if (!authReady || !user) return;
    let cancelled = false;
    (async () => {
      try {
        const profile = await ensureUserProfile('light');
        if (cancelled) return;
        setUserProfile(profile);
        if (profile.theme === 'dark' || profile.theme === 'light') {
          setTheme(profile.theme);
        }
        await refreshAllData(user.uid, null);
      } catch (err) {
        if (!cancelled) {
          notify(err instanceof Error ? err.message : 'Unable to load workspace data.', 'error');
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [authReady, user]);

  useEffect(() => {
    if (!user || !activeConversationId) {
      setMessages([]);
      return;
    }
    let cancelled = false;
    listMessagesForConversation(user.uid, activeConversationId)
      .then((msgs) => {
        if (!cancelled) setMessages(msgs);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [user, activeConversationId]);

  const handleThemeToggle = async (nextTheme: 'light' | 'dark') => {
    setTheme(nextTheme);
    if (user) {
      try {
        await updateUserProfile(user.uid, { theme: nextTheme });
      } catch {
        // non-blocking theme preference persistence
      }
    }
  };

  const handleNewTask = () => {
    setActiveConversationId(null);
    setActiveWorkflowId(null);
    setMessages([]);
    setSection('workspace');
    setMobileMenuOpen(false);
  };

  const handleSelectConversation = (convId: string) => {
    setActiveConversationId(convId);
    const conv = conversations.find((c) => c.id === convId);
    if (conv?.activeWorkflowId) {
      setActiveWorkflowId(conv.activeWorkflowId);
      const wf = workflows.find((w) => w.id === conv.activeWorkflowId);
      if (wf?.browserSessionId) setActiveSessionId(wf.browserSessionId);
    }
    if (conv?.studentId) setActiveStudentId(conv.studentId);
  };

  const handleResumeWorkflow = (wf: WorkflowRecord) => {
    setActiveWorkflowId(wf.id);
    if (wf.conversationId) setActiveConversationId(wf.conversationId);
    if (wf.studentId) setActiveStudentId(wf.studentId);
    if (wf.browserSessionId) setActiveSessionId(wf.browserSessionId);
    setSection('workspace');
    notify(`Loaded workflow "${wf.title}" at stage: ${wf.state.replace(/_/g, ' ')}`, 'info');
  };

  const handleOpenStudentInWorkspace = (student: StudentRecord) => {
    setActiveStudentId(student.id);
    const linkedWf = workflows.find((w) => w.studentId === student.id);
    if (linkedWf) {
      setActiveWorkflowId(linkedWf.id);
      if (linkedWf.conversationId) setActiveConversationId(linkedWf.conversationId);
    } else {
      setActiveConversationId(null);
      setActiveWorkflowId(null);
    }
    setSection('workspace');
  };

  const cdpIntegrations = useMemo(
    () => integrations.filter((i) => i.type === 'remote_cdp' && i.enabled),
    [integrations]
  );

  const portalBookmarks = useMemo(
    () => integrations.filter((i) => i.type === 'university_portal' && i.enabled),
    [integrations]
  );

  const pendingApprovalsCount = useMemo(
    () => approvals.filter((a) => a.status === 'pending').length,
    [approvals]
  );

  if (!authReady) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#F8FAFC] dark:bg-[#070D19]">
        <div className="flex items-center gap-3 px-5 py-3 rounded-xl bg-white dark:bg-[#0E1729] border border-slate-200/80 dark:border-slate-800 shadow-sm text-sm text-slate-600 dark:text-slate-300">
          <Loader2 className="w-4 h-4 text-blue-600 animate-spin" />
          <span>Initializing FLOW Workspace...</span>
        </div>
      </div>
    );
  }

  if (!user) {
    return (
      <AuthScreen
        theme={theme}
        onToggleTheme={(t) => void handleThemeToggle(t)}
        initialError={redirectAuthError}
      />
    );
  }

  const currentNavLabel = ALL_NAV_ITEMS.find((i) => i.id === section)?.label || 'AI Workspace';
  const userInitials = getUserInitials(user.displayName || userProfile?.displayName, user.email);

  const renderNavGroups = (onPick?: () => void) => (
    <div className="space-y-5">
      {NAV_GROUPS.map((group) => (
        <div key={group.label} className="space-y-1">
          <div className="px-3 pb-1 text-[11px] font-medium text-slate-500 tracking-wide">
            {group.label}
          </div>
          {group.items.map((item) => {
            const Icon = item.icon;
            const active = section === item.id;
            const badgeCount =
              item.id === 'active_workflows' && pendingApprovalsCount > 0 ? pendingApprovalsCount : 0;

            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setSection(item.id);
                  onPick?.();
                }}
                className={`w-full flex items-center justify-between px-3 py-2 rounded-lg text-[13px] font-medium transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-white/[0.11] text-white shadow-xs'
                    : 'text-slate-400 hover:text-slate-100 hover:bg-white/[0.05]'
                }`}
              >
                <span className="flex items-center gap-2.5 min-w-0">
                  <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-blue-400' : 'text-slate-500'}`} />
                  <span className="truncate">{item.label}</span>
                </span>
                {badgeCount > 0 && (
                  <span className="font-mono text-[11px] font-semibold text-amber-300 tabular-nums">
                    {badgeCount}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      ))}
    </div>
  );

  return (
    <div className="h-screen w-screen overflow-hidden flex bg-[#F8FAFC] dark:bg-[#070D19] text-slate-900 dark:text-slate-100">
      {/* Persistent Refined Dark Navy Sidebar */}
      <aside className="hidden md:flex md:flex-col w-64 shrink-0 bg-[#0B1220] dark:bg-[#090F1D] text-slate-200 border-r border-slate-800/80">
        <div className="h-14 px-5 flex items-center justify-between border-b border-white/[0.07]">
          <div className="flex items-center gap-2.5">
            <FlowLogoMark />
            <span className="text-base font-bold tracking-tight text-white">FLOW</span>
          </div>
        </div>

        <div className="p-3.5">
          <button
            type="button"
            onClick={handleNewTask}
            className="w-full flex items-center justify-center gap-2 px-3.5 py-2.5 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-500 rounded-xl shadow-sm shadow-blue-950/30 transition-colors whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            New Task
          </button>
        </div>

        <nav className="flex-1 overflow-y-auto px-3 pb-4">{renderNavGroups()}</nav>

        <div className="p-3.5 border-t border-white/[0.07] flex items-center justify-between gap-2.5 text-xs">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-blue-600/20 border border-blue-400/25 text-blue-200 font-semibold text-xs flex items-center justify-center shrink-0">
              {userInitials}
            </div>
            <div className="min-w-0">
              <div className="font-medium text-white truncate">
                {user.displayName || userProfile?.displayName || 'Administrator'}
              </div>
              <div className="text-[11px] text-slate-400 truncate">{user.email}</div>
            </div>
          </div>
          <button
            type="button"
            onClick={() => void signOutUser()}
            title="Sign Out"
            className="p-1.5 text-slate-400 hover:text-white hover:bg-white/10 rounded-lg transition-colors shrink-0"
          >
            <LogOut className="w-4 h-4" />
          </button>
        </div>
      </aside>

      {/* Mobile Collapsible Navigation Drawer */}
      {mobileMenuOpen && (
        <div
          className="fixed inset-0 z-50 md:hidden bg-slate-950/60 backdrop-blur-xs"
          onClick={() => setMobileMenuOpen(false)}
        >
          <div
            className="w-64 h-full bg-[#0B1220] text-slate-200 flex flex-col border-r border-slate-800"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="h-14 px-4 flex items-center justify-between border-b border-white/[0.07]">
              <div className="flex items-center gap-2.5">
                <FlowLogoMark />
                <span className="text-base font-bold text-white">FLOW</span>
              </div>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                className="p-1.5 text-slate-400 hover:text-white rounded-lg"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-3.5">
              <button
                type="button"
                onClick={handleNewTask}
                className="w-full flex items-center justify-center gap-2 px-3.5 py-2.5 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-500 rounded-xl"
              >
                <Plus className="w-4 h-4" />
                New Task
              </button>
            </div>
            <nav className="flex-1 overflow-y-auto px-3 pb-4">
              {renderNavGroups(() => setMobileMenuOpen(false))}
            </nav>
            <div className="p-3.5 border-t border-white/[0.07] flex items-center justify-between text-xs">
              <span className="truncate text-slate-300">{user.email}</span>
              <button
                type="button"
                onClick={() => void signOutUser()}
                className="p-1.5 text-slate-400 hover:text-white rounded-lg"
              >
                <LogOut className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Main Right Column: Frosted Glass Top Header + Active Page */}
      <div className="flex-1 flex flex-col min-w-0 min-h-0">
        <header className="h-14 shrink-0 px-4 sm:px-6 glass-header border-b border-slate-200/80 dark:border-slate-800/80 flex items-center justify-between gap-4 z-10">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation menu"
              className="md:hidden p-1.5 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400 truncate">
              <span className="font-semibold text-slate-900 dark:text-white whitespace-nowrap">FLOW</span>
              <span aria-hidden="true" className="text-slate-300 dark:text-slate-600">/</span>
              <span className="font-medium text-slate-700 dark:text-slate-200 truncate">{currentNavLabel}</span>
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => void handleThemeToggle(theme === 'light' ? 'dark' : 'light')}
              title={theme === 'light' ? 'Switch to Dark Navy theme' : 'Switch to Light theme'}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white bg-slate-100/90 dark:bg-slate-800/80 border border-slate-200/70 dark:border-slate-700/70 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              {theme === 'light' ? <Moon className="w-3.5 h-3.5" /> : <Sun className="w-3.5 h-3.5" />}
              <span className="hidden sm:inline">{theme === 'light' ? 'Dark Navy' : 'Light'}</span>
            </button>

            {section !== 'workspace' && (
              <button
                type="button"
                onClick={handleNewTask}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg shadow-xs transition-colors whitespace-nowrap shrink-0"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>New Task</span>
              </button>
            )}
          </div>
        </header>

        <main className="flex-1 min-h-0 overflow-y-auto">
          {section === 'workspace' && (
            <AIWorkspace
              uid={user.uid}
              userProfile={userProfile}
              conversations={conversations}
              activeConversationId={activeConversationId}
              messages={messages}
              students={students}
              activeStudentId={activeStudentId}
              workflows={workflows}
              activeWorkflowId={activeWorkflowId}
              approvals={approvals}
              uploadedDocs={uploadedDocs}
              extractedInfos={extractedInfos}
              generatedFiles={generatedFiles}
              credentials={credentials}
              cdpIntegrations={cdpIntegrations}
              portalBookmarks={portalBookmarks}
              selectedCdpUrl={selectedCdpUrl}
              onSelectCdpUrl={setSelectedCdpUrl}
              activeSessionId={activeSessionId}
              onSelectConversation={handleSelectConversation}
              onNewTask={handleNewTask}
              onSelectStudent={setActiveStudentId}
              onSessionChange={setActiveSessionId}
              onWorkflowSelect={setActiveWorkflowId}
              onRefreshData={() => refreshAllData(user.uid)}
              onPreviewFile={setPreviewFile}
              onNotify={notify}
            />
          )}

          {section === 'dashboard' && (
            <DashboardView
              students={students}
              workflows={workflows}
              invoices={invoices}
              approvals={approvals}
              activityLogs={activityLogs}
              onNavigate={setSection}
              onResumeWorkflow={handleResumeWorkflow}
              onStartNewTask={handleNewTask}
            />
          )}

          {section === 'students' && (
            <StudentsView
              uid={user.uid}
              students={students}
              workflows={workflows}
              uploadedDocs={uploadedDocs}
              generatedFiles={generatedFiles}
              invoices={invoices}
              onRefresh={() => refreshAllData(user.uid)}
              onOpenStudentInWorkspace={handleOpenStudentInWorkspace}
              onPreviewFile={setPreviewFile}
              onNotify={notify}
            />
          )}

          {section === 'active_workflows' && (
            <WorkflowsView
              mode="active"
              workflows={workflows}
              workflowSteps={workflowSteps}
              students={students}
              onResumeWorkflow={handleResumeWorkflow}
              onRefresh={() => refreshAllData(user.uid)}
              onNotify={notify}
            />
          )}

          {section === 'workflow_history' && (
            <WorkflowsView
              mode="history"
              workflows={workflows}
              workflowSteps={workflowSteps}
              students={students}
              onResumeWorkflow={handleResumeWorkflow}
              onRefresh={() => refreshAllData(user.uid)}
              onNotify={notify}
            />
          )}

          {section === 'documents' && (
            <DocumentsView
              uid={user.uid}
              students={students}
              uploadedDocs={uploadedDocs}
              extractedInfos={extractedInfos}
              generatedFiles={generatedFiles}
              invoices={invoices}
              onRefresh={() => refreshAllData(user.uid)}
              onPreviewFile={setPreviewFile}
              onNotify={notify}
            />
          )}

          {section === 'browser_sessions' && (
            <BrowserSessionsView
              uid={user.uid}
              storedSessions={browserSessions}
              onAttachSession={(sid) => {
                setActiveSessionId(sid);
                setSection('workspace');
              }}
              onRefresh={() => refreshAllData(user.uid)}
              onNotify={notify}
            />
          )}

          {section === 'activity_logs' && <ActivityLogsView logs={activityLogs} students={students} />}

          {section === 'settings' && (
            <SettingsView
              uid={user.uid}
              userProfile={userProfile}
              students={students}
              credentials={credentials}
              theme={theme}
              onThemeChange={(t) => void handleThemeToggle(t)}
              onRefresh={() => refreshAllData(user.uid)}
              onNotify={notify}
            />
          )}

          {section === 'integrations' && (
            <IntegrationsView
              uid={user.uid}
              integrations={integrations}
              onRefresh={() => refreshAllData(user.uid)}
              onNotify={notify}
            />
          )}
        </main>
      </div>

      {/* Real File Preview Modal */}
      <FilePreviewModal file={previewFile} onClose={() => setPreviewFile(null)} />

      {/* Non-blocking Frosted Toast */}
      {toast && (
        <div
          role="status"
          className={`fixed bottom-5 right-5 z-50 max-w-sm px-4 py-3 rounded-xl text-xs font-medium shadow-xl border backdrop-blur-md ${
            toast.tone === 'error'
              ? 'bg-red-50/95 dark:bg-red-950/95 border-red-200 dark:border-red-800 text-red-900 dark:text-red-100'
              : toast.tone === 'success'
                ? 'bg-emerald-50/95 dark:bg-emerald-950/95 border-emerald-200 dark:border-emerald-800 text-emerald-900 dark:text-emerald-100'
                : 'bg-slate-900/95 dark:bg-slate-800/95 border-slate-700 text-white'
          }`}
        >
          {toast.message}
        </div>
      )}
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <FlowApplication />
    </ErrorBoundary>
  );
}
