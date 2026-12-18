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
  ShieldCheck,
  Sun,
  Users,
  Workflow,
  X,
} from 'lucide-react';
import { AIWorkspace } from './components/AIWorkspace';
import { DashboardView } from './components/DashboardView';
import { DocumentsView } from './components/DocumentsView';
import { ErrorBoundary } from './components/ErrorBoundary';
import { FilePreviewModal } from './components/FilePreviewModal';
import { ActivityLogsView, BrowserSessionsView } from './components/OperationsViews';
import { IntegrationsView, SettingsView } from './components/SettingsIntegrationsView';
import { StudentsView } from './components/StudentsView';
import { WorkflowsView } from './components/WorkflowsView';
import { auth, signInWithGoogle, signOutUser } from './lib/firebase';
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
  startBrowserSessionServer,
  updateUserProfile,
  upsertBrowserSessionRecord,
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

const NAV_ITEMS: Array<{ id: NavSection; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { id: 'workspace', label: 'AI Workspace', icon: Bot },
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'students', label: 'Students', icon: Users },
  { id: 'active_workflows', label: 'Active Workflows', icon: Workflow },
  { id: 'workflow_history', label: 'Workflow History', icon: History },
  { id: 'documents', label: 'Documents', icon: FileStack },
  { id: 'browser_sessions', label: 'Browser Sessions', icon: MonitorPlay },
  { id: 'activity_logs', label: 'Activity Logs', icon: Activity },
  { id: 'settings', label: 'Settings', icon: Settings },
  { id: 'integrations', label: 'Integrations', icon: Link2 },
];

function FlowLogoMark() {
  return (
    <svg width="26" height="26" viewBox="0 0 28 28" fill="none" aria-hidden="true">
      <rect width="28" height="28" rx="7" fill="#1D4ED8" />
      <path d="M7.5 9.5H20.5M7.5 14H16.5M7.5 18.5H13" stroke="white" strokeWidth="2.4" strokeLinecap="round" />
      <circle cx="19.5" cy="18.5" r="2.2" fill="#93C5FD" />
    </svg>
  );
}

function FlowApplication() {
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [signingIn, setSigningIn] = useState(false);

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
    const unsub = onAuthStateChanged(auth, (u) => {
      setUser(u);
      setAuthReady(true);
    });
    return unsub;
  }, []);

  const refreshAllData = useCallback(async (uid: string, convOverride?: string | null) => {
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
  }, [activeConversationId]);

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

  const handleSignIn = async () => {
    setSigningIn(true);
    try {
      await signInWithGoogle();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Google Sign-In was cancelled or failed.', 'error');
    } finally {
      setSigningIn(false);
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

  const handleLaunchSandbox = async () => {
    if (!user) return;
    try {
      const created = await startBrowserSessionServer({ initialUrl: '/sandbox-portal' });
      setActiveSessionId(created.sessionId);
      await upsertBrowserSessionRecord(
        user.uid,
        created.sessionId,
        { currentUrl: created.url, pageTitle: created.title, status: 'active' },
        true
      );
      setSection('workspace');
      notify('Opened Meridian Federal University Sandbox Portal in Live Browser.', 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to launch sandbox portal.', 'error');
    }
  };

  const activeCdpUrl = useMemo(
    () => integrations.find((i) => i.type === 'remote_cdp' && i.enabled)?.endpointUrl,
    [integrations]
  );

  const pendingApprovalsCount = useMemo(
    () => approvals.filter((a) => a.status === 'pending').length,
    [approvals]
  );

  if (!authReady) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-[#091122]">
        <div className="flex items-center gap-2.5 text-sm text-slate-600 dark:text-slate-300">
          <Loader2 className="w-5 h-5 text-blue-700 animate-spin" />
          <span>Initializing FLOW Workspace...</span>
        </div>
      </div>
    );
  }

  // Clean Authenticated Entry Screen
  if (!user) {
    return (
      <div className="min-h-screen bg-slate-50 dark:bg-[#091122] flex flex-col lg:flex-row">
        <div className="lg:w-1/2 bg-[#0B162C] text-white p-8 sm:p-14 flex flex-col justify-between">
          <div className="flex items-center gap-3">
            <FlowLogoMark />
            <span className="text-xl font-bold tracking-tight">FLOW</span>
          </div>

          <div className="max-w-lg space-y-6 my-12">
            <h1 className="text-3xl sm:text-4xl font-bold tracking-tight leading-tight">
              Your intelligent administrative assistant for university portals
            </h1>
            <p className="text-sm sm:text-base text-slate-300 leading-relaxed">
              Automate undergraduate admissions, multimodal O’Level OCR extraction, passport photo preparation, portal login, and official PDF fee invoice downloads through a single conversational command centre.
            </p>
            <div className="grid sm:grid-cols-2 gap-4 pt-4 border-t border-slate-800 text-xs text-slate-300">
              <div>
                <div className="font-semibold text-white">Live Playwright Execution</div>
                <p className="mt-1 text-slate-400">Observe every navigation and form fill live, with instant manual takeover for CAPTCHAs or OTPs.</p>
              </div>
              <div>
                <div className="font-semibold text-white">Human Approval Gates</div>
                <p className="mt-1 text-slate-400">Explicit review before final submissions, conflict resolution, and persistent per-student isolation.</p>
              </div>
            </div>
          </div>

          <div className="text-xs text-slate-400">
            FLOW Administrative Automation Platform · University ICT &amp; Admissions Operations
          </div>
        </div>

        <div className="lg:w-1/2 flex items-center justify-center p-8 sm:p-14">
          <div className="w-full max-w-sm space-y-6">
            <div className="space-y-2">
              <h2 className="text-2xl font-bold text-slate-900 dark:text-white">Administrator Sign In</h2>
              <p className="text-sm text-slate-500 dark:text-slate-400">
                Sign in with your Google account to access isolated student records, persistent workflows, and live browser sessions.
              </p>
            </div>

            <button
              type="button"
              disabled={signingIn}
              onClick={() => void handleSignIn()}
              className="w-full flex items-center justify-center gap-2.5 px-5 py-3 text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-xl transition-colors disabled:opacity-50"
            >
              {signingIn ? <Loader2 className="w-4 h-4 animate-spin" /> : <ShieldCheck className="w-4 h-4" />}
              Continue with Google
            </button>

            <p className="text-xs text-slate-400 dark:text-slate-500 leading-relaxed">
              Every student dossier, workflow checkpoint, and encrypted portal credential is scoped strictly to your authenticated workspace.
            </p>
          </div>
        </div>
      </div>
    );
  }

  const currentNavLabel = NAV_ITEMS.find((i) => i.id === section)?.label || 'AI Workspace';

  return (
    <div className="h-screen w-screen overflow-hidden flex bg-slate-50 dark:bg-[#091122] text-slate-900 dark:text-slate-100">
      {/* Persistent Dark Navy Desktop Sidebar */}
      <aside className="hidden md:flex md:flex-col w-64 shrink-0 bg-[#0B162C] text-slate-200 border-r border-slate-800/80">
        <div className="px-5 py-4 flex items-center justify-between border-b border-slate-800/80">
          <div className="flex items-center gap-2.5">
            <FlowLogoMark />
            <span className="text-base font-bold tracking-tight text-white">FLOW</span>
          </div>
        </div>

        <div className="p-3">
          <button
            type="button"
            onClick={handleNewTask}
            className="w-full flex items-center justify-center gap-2 px-3.5 py-2.5 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-600 rounded-lg transition-colors whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            New Task
          </button>
        </div>

        <nav className="flex-1 overflow-y-auto px-3 pb-4 space-y-0.5">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = section === item.id;
            const badgeCount =
              item.id === 'active_workflows' && pendingApprovalsCount > 0 ? pendingApprovalsCount : 0;

            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setSection(item.id)}
                className={`w-full flex items-center justify-between px-3 py-2 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-blue-700/20 text-white'
                    : 'text-slate-300 hover:text-white hover:bg-slate-800/70'
                }`}
              >
                <span className="flex items-center gap-2.5">
                  <Icon className={`w-4 h-4 ${active ? 'text-blue-400' : 'text-slate-400'}`} />
                  {item.label}
                </span>
                {badgeCount > 0 && (
                  <span className="font-mono text-[11px] text-amber-300 tabular-nums">{badgeCount}</span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="p-3.5 border-t border-slate-800/80 flex items-center justify-between gap-2 text-xs">
          <div className="min-w-0">
            <div className="font-medium text-white truncate">{user.displayName || 'Administrator'}</div>
            <div className="text-[11px] text-slate-400 truncate">{user.email}</div>
          </div>
          <button
            type="button"
            onClick={() => void signOutUser()}
            title="Sign Out"
            className="p-1.5 text-slate-400 hover:text-white hover:bg-slate-800 rounded-lg shrink-0"
          >
            <LogOut className="w-4 h-4" />
          </button>
        </div>
      </aside>

      {/* Mobile Collapsible Navigation Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 md:hidden bg-slate-950/60" onClick={() => setMobileMenuOpen(false)}>
          <div
            className="w-64 h-full bg-[#0B162C] text-slate-200 flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-4 py-3.5 flex items-center justify-between border-b border-slate-800">
              <div className="flex items-center gap-2">
                <FlowLogoMark />
                <span className="text-base font-bold text-white">FLOW</span>
              </div>
              <button type="button" onClick={() => setMobileMenuOpen(false)} className="p-1 text-slate-400">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-3">
              <button
                type="button"
                onClick={handleNewTask}
                className="w-full flex items-center justify-center gap-2 px-3 py-2 text-xs font-semibold text-white bg-blue-700 rounded-lg"
              >
                <Plus className="w-4 h-4" />
                New Task
              </button>
            </div>
            <nav className="flex-1 overflow-y-auto px-3 space-y-0.5">
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const active = section === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setSection(item.id);
                      setMobileMenuOpen(false);
                    }}
                    className={`w-full flex items-center gap-2.5 px-3 py-2.5 rounded-lg text-xs font-medium ${
                      active ? 'bg-blue-700/20 text-white' : 'text-slate-300 hover:bg-slate-800'
                    }`}
                  >
                    <Icon className="w-4 h-4" />
                    {item.label}
                  </button>
                );
              })}
            </nav>
            <div className="p-3 border-t border-slate-800 flex items-center justify-between text-xs">
              <span className="truncate text-slate-300">{user.email}</span>
              <button type="button" onClick={() => void signOutUser()} className="p-1.5 text-slate-400">
                <LogOut className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Main Right Column: Top Header + Active Page */}
      <div className="flex-1 flex flex-col min-w-0 min-h-0">
        <header className="h-13 shrink-0 px-4 sm:px-6 bg-white dark:bg-[#0F1B33] border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="md:hidden p-1.5 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400 truncate">
              <span className="font-semibold text-slate-900 dark:text-white whitespace-nowrap">FLOW</span>
              <span aria-hidden="true">/</span>
              <span className="truncate">{currentNavLabel}</span>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => void handleThemeToggle(theme === 'light' ? 'dark' : 'light')}
              title={theme === 'light' ? 'Switch to Dark Navy theme' : 'Switch to Light theme'}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white bg-slate-100 dark:bg-slate-800 rounded-lg transition-colors whitespace-nowrap"
            >
              {theme === 'light' ? <Moon className="w-3.5 h-3.5" /> : <Sun className="w-3.5 h-3.5" />}
              <span className="hidden sm:inline">{theme === 'light' ? 'Dark Navy' : 'Light'}</span>
            </button>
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
              cdpUrl={activeCdpUrl}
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
              onLaunchSandbox={() => void handleLaunchSandbox()}
              onNotify={notify}
            />
          )}
        </main>
      </div>

      {/* Real File Preview Modal */}
      <FilePreviewModal file={previewFile} onClose={() => setPreviewFile(null)} />

      {/* Non-blocking Toast */}
      {toast && (
        <div
          role="status"
          className={`fixed bottom-4 right-4 z-50 max-w-sm px-4 py-3 rounded-xl text-xs font-medium shadow-lg border ${
            toast.tone === 'error'
              ? 'bg-red-50 dark:bg-red-950 border-red-300 dark:border-red-800 text-red-900 dark:text-red-100'
              : toast.tone === 'success'
                ? 'bg-emerald-50 dark:bg-emerald-950 border-emerald-300 dark:border-emerald-800 text-emerald-900 dark:text-emerald-100'
                : 'bg-slate-900 dark:bg-slate-800 border-slate-700 text-white'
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
