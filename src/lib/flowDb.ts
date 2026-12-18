import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import { auth, db, getAuthToken, handleFirestoreError, OperationType } from './firebase';
import type {
  ActivityLogRecord,
  AgentApiResponse,
  ApprovalRecord,
  BrowserSessionRecord,
  ConversationRecord,
  ExtractedInfoRecord,
  GeneratedFileRecord,
  IntegrationRecord,
  InvoiceRecord,
  MessageRecord,
  SecureCredentialRecord,
  StudentRecord,
  UploadedDocumentRecord,
  UserProfile,
  WorkflowRecord,
  WorkflowStepRecord,
} from '../types/flow';

export function makeSafeId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 10);
  return `${prefix}_${Date.now()}_${rand}`.replace(/[^a-zA-Z0-9_\-]/g, '');
}

function cleanStr(val: unknown, maxLen: number): string | undefined {
  if (typeof val !== 'string') return undefined;
  const trimmed = val.trim();
  return trimmed.slice(0, maxLen);
}

function cleanStrList(val: unknown, maxItems: number, maxItemLen = 200): string[] | undefined {
  if (!Array.isArray(val)) return undefined;
  return val
    .map((v) => String(v ?? '').trim().slice(0, maxItemLen))
    .filter(Boolean)
    .slice(0, maxItems);
}

function stripUndefined<T extends Record<string, unknown>>(obj: T): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v !== undefined) out[k] = v;
  }
  return out;
}

export function formatTimestamp(ts: unknown): string {
  if (!ts) return 'Just now';
  if (typeof ts === 'object' && ts !== null && 'toDate' in ts && typeof (ts as { toDate: () => Date }).toDate === 'function') {
    return (ts as { toDate: () => Date }).toDate().toLocaleString('en-US', {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  }
  if (typeof ts === 'string') {
    const d = new Date(ts);
    if (!Number.isNaN(d.getTime())) {
      return d.toLocaleString('en-US', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
    }
  }
  return 'Just now';
}

export function sortByNewest<T extends { createdAt?: unknown; updatedAt?: unknown }>(items: T[]): T[] {
  const toMs = (v: unknown): number => {
    if (!v) return 0;
    if (typeof v === 'object' && v !== null && 'toMillis' in v && typeof (v as { toMillis: () => number }).toMillis === 'function') {
      return (v as { toMillis: () => number }).toMillis();
    }
    if (typeof v === 'string') return new Date(v).getTime() || 0;
    return 0;
  };
  return [...items].sort((a, b) => (toMs(b.updatedAt || b.createdAt) - toMs(a.updatedAt || a.createdAt)));
}

// --- User Profile ---

export async function ensureUserProfile(defaultTheme: 'light' | 'dark' = 'light'): Promise<UserProfile> {
  const user = auth.currentUser;
  if (!user) throw new Error('User not authenticated');
  const path = `users/${user.uid}`;
  try {
    const ref = doc(db, 'users', user.uid);
    const snap = await getDoc(ref);
    if (snap.exists()) {
      return snap.data() as UserProfile;
    }
    const profile: Record<string, unknown> = stripUndefined({
      uid: user.uid,
      displayName: cleanStr(user.displayName || user.email?.split('@')[0] || 'Administrator', 160) || 'Administrator',
      email: cleanStr(user.email || '', 254) || '',
      photoURL: cleanStr(user.photoURL || '', 500),
      organization: 'University ICT Centre',
      theme: defaultTheme,
      autonomyMode: 'balanced',
      allowedDomains: [],
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await setDoc(ref, profile);
    return profile as unknown as UserProfile;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function updateUserProfile(
  uid: string,
  updates: Partial<Pick<UserProfile, 'displayName' | 'organization' | 'theme' | 'autonomyMode' | 'allowedDomains'>>
): Promise<void> {
  const path = `users/${uid}`;
  try {
    const payload = stripUndefined({
      displayName: updates.displayName !== undefined ? cleanStr(updates.displayName, 160) : undefined,
      organization: updates.organization !== undefined ? cleanStr(updates.organization, 200) : undefined,
      theme: updates.theme,
      autonomyMode: updates.autonomyMode,
      allowedDomains: updates.allowedDomains !== undefined ? cleanStrList(updates.allowedDomains, 30, 120) : undefined,
      updatedAt: serverTimestamp(),
    });
    await updateDoc(doc(db, 'users', uid), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

// --- Generic Owner-Scoped List Helper ---

async function listOwned<T extends { createdAt?: unknown; updatedAt?: unknown }>(
  colName: string,
  ownerId: string,
  max = 60
): Promise<T[]> {
  try {
    const q = query(collection(db, colName), where('ownerId', '==', ownerId), limit(max));
    const snap = await getDocs(q);
    return sortByNewest(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Record<string, unknown>) })) as unknown as T[]);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, colName);
  }
}

// --- Students ---

export const listStudents = (ownerId: string) => listOwned<StudentRecord>('students', ownerId, 80);

export async function saveStudent(
  ownerId: string,
  data: Partial<StudentRecord> & { fullName: string },
  existingId?: string
): Promise<StudentRecord> {
  const id = existingId || makeSafeId('stu');
  const path = `students/${id}`;
  try {
    const base = stripUndefined({
      fullName: cleanStr(data.fullName, 160) || 'Unnamed Student',
      surname: cleanStr(data.surname, 80),
      firstName: cleanStr(data.firstName, 80),
      middleName: cleanStr(data.middleName, 80),
      dob: cleanStr(data.dob, 40),
      gender: cleanStr(data.gender, 32),
      email: cleanStr(data.email, 254),
      phone: cleanStr(data.phone, 40),
      stateOfOrigin: cleanStr(data.stateOfOrigin, 80),
      lga: cleanStr(data.lga, 120),
      programme: cleanStr(data.programme, 160),
      jambRegNo: cleanStr(data.jambRegNo, 64),
      examNumber: cleanStr(data.examNumber, 64),
      examYear: cleanStr(data.examYear, 16),
      universityUrl: cleanStr(data.universityUrl, 500),
      applicationRef: cleanStr(data.applicationRef, 120),
      portalUsername: cleanStr(data.portalUsername, 160),
      status: data.status || 'in_progress',
      notes: cleanStr(data.notes, 1000),
      updatedAt: serverTimestamp(),
    });

    if (existingId) {
      await updateDoc(doc(db, 'students', id), base);
    } else {
      await setDoc(doc(db, 'students', id), {
        ...base,
        ownerId,
        createdAt: serverTimestamp(),
      });
    }
    return { id, ownerId, ...(base as Record<string, unknown>) } as StudentRecord;
  } catch (error) {
    handleFirestoreError(error, existingId ? OperationType.UPDATE : OperationType.CREATE, path);
  }
}

export async function removeStudent(id: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'students', id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `students/${id}`);
  }
}

// --- Conversations & Messages ---

export const listConversations = (ownerId: string) => listOwned<ConversationRecord>('conversations', ownerId, 40);

export async function createConversation(
  ownerId: string,
  title: string,
  opts?: { studentId?: string; activeWorkflowId?: string; targetUrl?: string }
): Promise<ConversationRecord> {
  const id = makeSafeId('conv');
  const payload = stripUndefined({
    ownerId,
    title: cleanStr(title, 200) || 'New Task',
    studentId: cleanStr(opts?.studentId, 128),
    activeWorkflowId: cleanStr(opts?.activeWorkflowId, 128),
    targetUrl: cleanStr(opts?.targetUrl, 500),
    lastMessagePreview: '',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  try {
    await setDoc(doc(db, 'conversations', id), payload);
    return { id, ...(payload as Record<string, unknown>) } as ConversationRecord;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `conversations/${id}`);
  }
}

export async function updateConversation(
  id: string,
  updates: Partial<Pick<ConversationRecord, 'title' | 'studentId' | 'activeWorkflowId' | 'targetUrl' | 'lastMessagePreview'>>
): Promise<void> {
  const payload = stripUndefined({
    title: updates.title !== undefined ? cleanStr(updates.title, 200) : undefined,
    studentId: updates.studentId !== undefined ? cleanStr(updates.studentId, 128) : undefined,
    activeWorkflowId: updates.activeWorkflowId !== undefined ? cleanStr(updates.activeWorkflowId, 128) : undefined,
    targetUrl: updates.targetUrl !== undefined ? cleanStr(updates.targetUrl, 500) : undefined,
    lastMessagePreview: updates.lastMessagePreview !== undefined ? cleanStr(updates.lastMessagePreview, 300) : undefined,
    updatedAt: serverTimestamp(),
  });
  try {
    await updateDoc(doc(db, 'conversations', id), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `conversations/${id}`);
  }
}

export async function listMessagesForConversation(ownerId: string, conversationId: string): Promise<MessageRecord[]> {
  try {
    const q = query(
      collection(db, 'messages'),
      where('ownerId', '==', ownerId),
      where('conversationId', '==', conversationId),
      limit(100)
    );
    const snap = await getDocs(q);
    const msgs = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Record<string, unknown>) }) as MessageRecord);
    return sortByNewest(msgs).reverse();
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'messages');
  }
}

export async function addMessage(
  ownerId: string,
  data: Omit<MessageRecord, 'id' | 'ownerId' | 'createdAt'>
): Promise<MessageRecord> {
  const id = makeSafeId('msg');
  const payload = stripUndefined({
    ownerId,
    conversationId: data.conversationId,
    workflowId: cleanStr(data.workflowId, 128),
    role: data.role,
    content: (data.content || '').slice(0, 12000),
    attachmentIds: cleanStrList(data.attachmentIds, 20, 128),
    approvalId: cleanStr(data.approvalId, 128),
    planSteps: cleanStrList(data.planSteps, 20, 240),
    createdAt: serverTimestamp(),
  });
  try {
    await setDoc(doc(db, 'messages', id), payload);
    return { id, ...(payload as Record<string, unknown>) } as MessageRecord;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `messages/${id}`);
  }
}

// --- Workflows & Steps ---

export const listWorkflows = (ownerId: string) => listOwned<WorkflowRecord>('workflows', ownerId, 60);
export const listWorkflowSteps = (ownerId: string) => listOwned<WorkflowStepRecord>('workflow_steps', ownerId, 120);

export async function createWorkflow(
  ownerId: string,
  data: Omit<WorkflowRecord, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>
): Promise<WorkflowRecord> {
  const id = makeSafeId('wf');
  const payload = stripUndefined({
    ownerId,
    studentId: cleanStr(data.studentId, 128),
    conversationId: cleanStr(data.conversationId, 128),
    title: cleanStr(data.title, 200) || 'Administrative Workflow',
    instruction: cleanStr(data.instruction, 4000),
    targetUrl: cleanStr(data.targetUrl, 500),
    state: data.state,
    currentStage: cleanStr(data.currentStage, 120),
    stages: cleanStrList(data.stages, 20, 120),
    completedStages: cleanStrList(data.completedStages, 20, 120),
    missingFields: cleanStrList(data.missingFields, 20, 120),
    browserSessionId: cleanStr(data.browserSessionId, 128),
    applicationRef: cleanStr(data.applicationRef, 120),
    confirmationMessage: cleanStr(data.confirmationMessage, 1000),
    lastError: cleanStr(data.lastError, 1000),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  try {
    await setDoc(doc(db, 'workflows', id), payload);
    return { id, ...(payload as Record<string, unknown>) } as WorkflowRecord;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `workflows/${id}`);
  }
}

export async function updateWorkflow(
  id: string,
  updates: Partial<Omit<WorkflowRecord, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>>
): Promise<void> {
  const payload = stripUndefined({
    title: updates.title !== undefined ? cleanStr(updates.title, 200) : undefined,
    instruction: updates.instruction !== undefined ? cleanStr(updates.instruction, 4000) : undefined,
    studentId: updates.studentId !== undefined ? cleanStr(updates.studentId, 128) : undefined,
    conversationId: updates.conversationId !== undefined ? cleanStr(updates.conversationId, 128) : undefined,
    targetUrl: updates.targetUrl !== undefined ? cleanStr(updates.targetUrl, 500) : undefined,
    state: updates.state,
    currentStage: updates.currentStage !== undefined ? cleanStr(updates.currentStage, 120) : undefined,
    stages: updates.stages !== undefined ? cleanStrList(updates.stages, 20, 120) : undefined,
    completedStages: updates.completedStages !== undefined ? cleanStrList(updates.completedStages, 20, 120) : undefined,
    missingFields: updates.missingFields !== undefined ? cleanStrList(updates.missingFields, 20, 120) : undefined,
    browserSessionId: updates.browserSessionId !== undefined ? cleanStr(updates.browserSessionId, 128) : undefined,
    applicationRef: updates.applicationRef !== undefined ? cleanStr(updates.applicationRef, 120) : undefined,
    confirmationMessage: updates.confirmationMessage !== undefined ? cleanStr(updates.confirmationMessage, 1000) : undefined,
    lastError: updates.lastError !== undefined ? cleanStr(updates.lastError, 1000) : undefined,
    updatedAt: serverTimestamp(),
  });
  try {
    await updateDoc(doc(db, 'workflows', id), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `workflows/${id}`);
  }
}

export async function addWorkflowStep(
  ownerId: string,
  data: Omit<WorkflowStepRecord, 'id' | 'ownerId' | 'createdAt'>
): Promise<WorkflowStepRecord> {
  const id = makeSafeId('step');
  const payload = stripUndefined({
    ownerId,
    workflowId: data.workflowId,
    studentId: cleanStr(data.studentId, 128),
    toolName: cleanStr(data.toolName, 80) || 'action',
    summary: cleanStr(data.summary, 1000) || '',
    url: cleanStr(data.url, 500),
    status: data.status,
    createdAt: serverTimestamp(),
  });
  try {
    await setDoc(doc(db, 'workflow_steps', id), payload);
    return { id, ...(payload as Record<string, unknown>) } as WorkflowStepRecord;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `workflow_steps/${id}`);
  }
}

// --- Documents, Extractions, Generated Files, Invoices ---

export const listUploadedDocuments = (ownerId: string) => listOwned<UploadedDocumentRecord>('uploaded_documents', ownerId, 100);
export const listExtractedInfo = (ownerId: string) => listOwned<ExtractedInfoRecord>('extracted_information', ownerId, 80);
export const listGeneratedFiles = (ownerId: string) => listOwned<GeneratedFileRecord>('generated_files', ownerId, 80);
export const listInvoices = (ownerId: string) => listOwned<InvoiceRecord>('invoices', ownerId, 80);
export const listApprovals = (ownerId: string) => listOwned<ApprovalRecord>('approvals', ownerId, 80);
export const listActivityLogs = (ownerId: string) => listOwned<ActivityLogRecord>('activity_logs', ownerId, 120);
export const listBrowserSessions = (ownerId: string) => listOwned<BrowserSessionRecord>('browser_sessions', ownerId, 40);
export const listIntegrations = (ownerId: string) => listOwned<IntegrationRecord>('integrations', ownerId, 30);
export const listSecureCredentials = (ownerId: string) => listOwned<SecureCredentialRecord>('secure_credentials', ownerId, 40);

export async function saveUploadedDocument(
  ownerId: string,
  data: Omit<UploadedDocumentRecord, 'id' | 'ownerId' | 'createdAt'>
): Promise<UploadedDocumentRecord> {
  const id = makeSafeId('doc');
  const payload = stripUndefined({
    ownerId,
    studentId: cleanStr(data.studentId, 128),
    workflowId: cleanStr(data.workflowId, 128),
    fileName: cleanStr(data.fileName, 260) || 'document',
    storedName: cleanStr(data.storedName, 260) || 'file',
    mimeType: cleanStr(data.mimeType, 120) || 'application/octet-stream',
    sizeBytes: Number(data.sizeBytes) || 0,
    documentType: cleanStr(data.documentType, 80),
    variant: data.variant,
    originalDocumentId: cleanStr(data.originalDocumentId, 128),
    width: typeof data.width === 'number' ? data.width : undefined,
    height: typeof data.height === 'number' ? data.height : undefined,
    downloadUrl: cleanStr(data.downloadUrl, 500) || '',
    createdAt: serverTimestamp(),
  });
  try {
    await setDoc(doc(db, 'uploaded_documents', id), payload);
    return { id, ...(payload as Record<string, unknown>) } as UploadedDocumentRecord;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `uploaded_documents/${id}`);
  }
}

export async function saveExtractedInfo(
  ownerId: string,
  data: Omit<ExtractedInfoRecord, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>
): Promise<ExtractedInfoRecord> {
  const id = makeSafeId('ext');
  const payload = stripUndefined({
    ownerId,
    studentId: cleanStr(data.studentId, 128),
    documentId: data.documentId,
    workflowId: cleanStr(data.workflowId, 128),
    documentType: cleanStr(data.documentType, 80) || 'Document',
    confidence: data.confidence,
    extractedData: data.extractedData || {},
    unclearFields: cleanStrList(data.unclearFields, 20, 160),
    conflicts: cleanStrList(data.conflicts, 20, 240),
    verified: Boolean(data.verified),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  try {
    await setDoc(doc(db, 'extracted_information', id), payload);
    return { id, ...(payload as Record<string, unknown>) } as ExtractedInfoRecord;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `extracted_information/${id}`);
  }
}

export async function updateExtractedInfo(
  id: string,
  updates: Partial<Pick<ExtractedInfoRecord, 'studentId' | 'extractedData' | 'unclearFields' | 'conflicts' | 'verified'>>
): Promise<void> {
  const payload = stripUndefined({
    studentId: updates.studentId !== undefined ? cleanStr(updates.studentId, 128) : undefined,
    extractedData: updates.extractedData,
    unclearFields: updates.unclearFields !== undefined ? cleanStrList(updates.unclearFields, 20, 160) : undefined,
    conflicts: updates.conflicts !== undefined ? cleanStrList(updates.conflicts, 20, 240) : undefined,
    verified: updates.verified,
    updatedAt: serverTimestamp(),
  });
  try {
    await updateDoc(doc(db, 'extracted_information', id), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `extracted_information/${id}`);
  }
}

export async function saveGeneratedFile(
  ownerId: string,
  data: Omit<GeneratedFileRecord, 'id' | 'ownerId' | 'createdAt'>
): Promise<GeneratedFileRecord> {
  const id = makeSafeId('gen');
  const payload = stripUndefined({
    ownerId,
    studentId: cleanStr(data.studentId, 128),
    workflowId: cleanStr(data.workflowId, 128),
    fileName: cleanStr(data.fileName, 260) || 'file.pdf',
    storedName: cleanStr(data.storedName, 260) || 'file.pdf',
    mimeType: cleanStr(data.mimeType, 120) || 'application/pdf',
    sizeBytes: Number(data.sizeBytes) || 0,
    sourceUrl: cleanStr(data.sourceUrl, 1000),
    category: data.category,
    downloadUrl: cleanStr(data.downloadUrl, 500) || '',
    createdAt: serverTimestamp(),
  });
  try {
    await setDoc(doc(db, 'generated_files', id), payload);
    return { id, ...(payload as Record<string, unknown>) } as GeneratedFileRecord;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `generated_files/${id}`);
  }
}

export async function saveInvoice(
  ownerId: string,
  data: Omit<InvoiceRecord, 'id' | 'ownerId' | 'createdAt'>
): Promise<InvoiceRecord> {
  const id = makeSafeId('inv');
  const payload = stripUndefined({
    ownerId,
    studentId: cleanStr(data.studentId, 128),
    workflowId: cleanStr(data.workflowId, 128),
    invoiceNumber: cleanStr(data.invoiceNumber, 120) || 'INV',
    feeType: cleanStr(data.feeType, 120) || 'School Fees',
    academicSession: cleanStr(data.academicSession, 64),
    amount: cleanStr(data.amount, 64),
    portalUrl: cleanStr(data.portalUrl, 1000),
    status: data.status,
    fileId: cleanStr(data.fileId, 128),
    downloadUrl: cleanStr(data.downloadUrl, 500) || '',
    createdAt: serverTimestamp(),
  });
  try {
    await setDoc(doc(db, 'invoices', id), payload);
    return { id, ...(payload as Record<string, unknown>) } as InvoiceRecord;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `invoices/${id}`);
  }
}

export async function createApproval(
  ownerId: string,
  data: Omit<ApprovalRecord, 'id' | 'ownerId' | 'status' | 'createdAt' | 'updatedAt'>
): Promise<ApprovalRecord> {
  const id = makeSafeId('apr');
  const payload = stripUndefined({
    ownerId,
    workflowId: data.workflowId,
    studentId: cleanStr(data.studentId, 128),
    conversationId: cleanStr(data.conversationId, 128),
    approvalType: data.approvalType,
    title: cleanStr(data.title, 200) || 'Approval Required',
    description: cleanStr(data.description, 2000) || '',
    previewSummary: data.previewSummary,
    screenshotUrl: cleanStr(data.screenshotUrl, 500),
    options: cleanStrList(data.options, 6, 80) || ['Approve', 'Cancel'],
    status: 'pending',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  try {
    await setDoc(doc(db, 'approvals', id), payload);
    return { id, ...(payload as Record<string, unknown>) } as ApprovalRecord;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `approvals/${id}`);
  }
}

export async function resolveApproval(
  id: string,
  decision: string,
  decisionNote?: string,
  cancelled = false
): Promise<void> {
  const payload = stripUndefined({
    status: cancelled ? 'cancelled' : 'resolved',
    decision: cleanStr(decision, 120) || 'Approved',
    decisionNote: cleanStr(decisionNote, 1000),
    updatedAt: serverTimestamp(),
  });
  try {
    await updateDoc(doc(db, 'approvals', id), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `approvals/${id}`);
  }
}

export async function addActivityLog(
  ownerId: string,
  data: Omit<ActivityLogRecord, 'id' | 'ownerId' | 'createdAt'>
): Promise<void> {
  const id = makeSafeId('log');
  const payload = stripUndefined({
    ownerId,
    workflowId: cleanStr(data.workflowId, 128),
    studentId: cleanStr(data.studentId, 128),
    website: cleanStr(data.website, 500),
    action: cleanStr(data.action, 200) || 'Action',
    result: cleanStr(data.result, 1000) || 'Completed',
    approvalStatus: cleanStr(data.approvalStatus, 64),
    workflowStatus: cleanStr(data.workflowStatus, 64) || 'active',
    errorDetails: cleanStr(data.errorDetails, 1000),
    downloadedFile: cleanStr(data.downloadedFile, 260),
    createdAt: serverTimestamp(),
  });
  try {
    await setDoc(doc(db, 'activity_logs', id), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `activity_logs/${id}`);
  }
}

export async function upsertBrowserSessionRecord(
  ownerId: string,
  sessionId: string,
  data: Partial<Omit<BrowserSessionRecord, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>>,
  isCreate = false
): Promise<void> {
  const safeId = sessionId.replace(/[^a-zA-Z0-9_\-]/g, '_').slice(0, 128);
  const path = `browser_sessions/${safeId}`;
  try {
    const ref = doc(db, 'browser_sessions', safeId);
    const snap = isCreate ? null : await getDoc(ref);
    if (!snap || !snap.exists()) {
      await setDoc(
        ref,
        stripUndefined({
          ownerId,
          workflowId: cleanStr(data.workflowId, 128),
          studentId: cleanStr(data.studentId, 128),
          currentUrl: cleanStr(data.currentUrl, 1000),
          pageTitle: cleanStr(data.pageTitle, 300),
          status: data.status || 'active',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        })
      );
    } else {
      await updateDoc(
        ref,
        stripUndefined({
          workflowId: data.workflowId !== undefined ? cleanStr(data.workflowId, 128) : undefined,
          studentId: data.studentId !== undefined ? cleanStr(data.studentId, 128) : undefined,
          currentUrl: data.currentUrl !== undefined ? cleanStr(data.currentUrl, 1000) : undefined,
          pageTitle: data.pageTitle !== undefined ? cleanStr(data.pageTitle, 300) : undefined,
          status: data.status,
          updatedAt: serverTimestamp(),
        })
      );
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function saveIntegration(
  ownerId: string,
  data: Omit<IntegrationRecord, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>
): Promise<IntegrationRecord> {
  const id = makeSafeId('int');
  const payload = stripUndefined({
    ownerId,
    name: cleanStr(data.name, 160) || 'Integration',
    type: data.type,
    endpointUrl: cleanStr(data.endpointUrl, 500) || '',
    enabled: Boolean(data.enabled),
    notes: cleanStr(data.notes, 500),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  try {
    await setDoc(doc(db, 'integrations', id), payload);
    return { id, ...(payload as Record<string, unknown>) } as IntegrationRecord;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `integrations/${id}`);
  }
}

export async function removeIntegration(id: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'integrations', id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `integrations/${id}`);
  }
}

export async function saveSecureCredential(
  ownerId: string,
  data: Omit<SecureCredentialRecord, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>
): Promise<SecureCredentialRecord> {
  const id = makeSafeId('cred');
  const payload = stripUndefined({
    ownerId,
    studentId: cleanStr(data.studentId, 128),
    label: cleanStr(data.label, 160) || 'Portal Login',
    portalDomain: cleanStr(data.portalDomain, 255) || '',
    username: cleanStr(data.username, 200) || '',
    encryptedSecret: data.encryptedSecret,
    iv: data.iv,
    authTag: data.authTag,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  try {
    await setDoc(doc(db, 'secure_credentials', id), payload);
    return { id, ...(payload as Record<string, unknown>) } as SecureCredentialRecord;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `secure_credentials/${id}`);
  }
}

export async function removeSecureCredential(id: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'secure_credentials', id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `secure_credentials/${id}`);
  }
}

// --- Authenticated Backend API Helpers ---

export async function apiFetch<T>(url: string, options: RequestInit = {}): Promise<T> {
  const token = await getAuthToken();
  const headers = new Headers(options.headers);
  headers.set('Authorization', `Bearer ${token}`);
  if (!(options.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  const resp = await fetch(url, { ...options, headers });
  const text = await resp.text();
  let json: unknown;
  try {
    json = text ? JSON.parse(text) : {};
  } catch {
    json = { error: text };
  }
  if (!resp.ok) {
    const errMsg = (json as { error?: string })?.error || `Request failed (${resp.status})`;
    throw new Error(errMsg);
  }
  return json as T;
}

export async function uploadFilesToServer(files: File[]) {
  const form = new FormData();
  for (const f of files) {
    form.append('files', f);
  }
  return apiFetch<{
    files: Array<{
      fileName: string;
      storedName: string;
      bucket: 'uploads';
      mimeType: string;
      sizeBytes: number;
      width?: number;
      height?: number;
      downloadUrl: string;
    }>;
  }>('/api/files/upload', { method: 'POST', body: form });
}

export async function extractDocumentServer(payload: {
  storedName: string;
  bucket: 'uploads' | 'processed';
  mimeType: string;
  fileName: string;
  existingStudent?: Partial<StudentRecord>;
}) {
  return apiFetch<{
    extracted: {
      document_type: string;
      candidate_name: string;
      surname: string;
      first_name: string;
      middle_name: string;
      date_of_birth: string;
      gender: string;
      state_of_origin: string;
      lga: string;
      exam_body: string;
      exam_number: string;
      exam_year: string;
      jamb_reg_no: string;
      programme: string;
      subjects: Array<{ subject: string; grade: string }>;
      confidence: 'high' | 'medium' | 'low';
      unclear_fields: string[];
      conflicts: string[];
      summary: string;
    };
  }>('/api/documents/extract', { method: 'POST', body: JSON.stringify(payload) });
}

export async function prepareImageServer(payload: {
  storedName: string;
  originalFileName: string;
  targetWidth?: number;
  targetHeight?: number;
  maxSizeKb?: number;
  format?: 'jpeg' | 'png' | 'webp';
}) {
  return apiFetch<{
    fileName: string;
    storedName: string;
    bucket: 'processed';
    mimeType: string;
    sizeBytes: number;
    width?: number;
    height?: number;
    downloadUrl: string;
  }>('/api/files/prepare-image', { method: 'POST', body: JSON.stringify(payload) });
}

export async function encryptCredentialServer(password: string) {
  return apiFetch<{ encryptedSecret: string; iv: string; authTag: string }>('/api/credentials/encrypt', {
    method: 'POST',
    body: JSON.stringify({ password }),
  });
}

export interface AgentStreamProgress {
  type: 'plan' | 'session' | 'tool_start' | 'tool_done' | 'approval' | 'status';
  workflowTitle?: string;
  targetUrl?: string;
  planSteps?: string[];
  sessionId?: string;
  runtimeMode?: 'cloud_chromium' | 'remote_cdp';
  toolName?: string;
  summary?: string;
  url?: string;
  status?: 'running' | 'succeeded' | 'paused' | 'failed';
  stage?: string;
  timestamp: string;
}

export function isAbortError(err: unknown): boolean {
  if (!err) return false;
  if (err instanceof DOMException && err.name === 'AbortError') return true;
  if (err instanceof Error && err.name === 'AbortError') return true;
  return false;
}

async function streamAgentEndpoint(
  endpoint: string,
  payload: Record<string, unknown>,
  onProgress?: (ev: AgentStreamProgress) => void,
  signal?: AbortSignal
): Promise<AgentApiResponse> {
  const token = await getAuthToken();

  const internalController = new AbortController();
  let abortedByUser = false;
  let timedOutReason: string | null = null;

  const onExternalAbort = () => {
    abortedByUser = true;
    internalController.abort();
  };

  if (signal) {
    if (signal.aborted) {
      const abortErr = new Error('Automation stopped.');
      abortErr.name = 'AbortError';
      throw abortErr;
    }
    signal.addEventListener('abort', onExternalAbort, { once: true });
  }

  let readTimeout: ReturnType<typeof setTimeout> | null = null;
  let progressTimeout: ReturnType<typeof setTimeout> | null = null;

  const clearTimers = () => {
    if (readTimeout) clearTimeout(readTimeout);
    if (progressTimeout) clearTimeout(progressTimeout);
    readTimeout = null;
    progressTimeout = null;
  };

  const resetReadTimer = () => {
    if (readTimeout) clearTimeout(readTimeout);
    readTimeout = setTimeout(() => {
      timedOutReason = 'The automation server stopped responding. Click Retry to run again.';
      internalController.abort();
    }, 45_000);
  };

  const resetProgressTimer = () => {
    if (progressTimeout) clearTimeout(progressTimeout);
    progressTimeout = setTimeout(() => {
      timedOutReason = 'The AI model took too long to respond without progress. Click Retry to try again.';
      internalController.abort();
    }, 90_000);
  };

  resetReadTimer();
  resetProgressTimer();

  try {
    const resp = await fetch(endpoint, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
        Accept: 'text/event-stream',
      },
      body: JSON.stringify(payload),
      signal: internalController.signal,
    });

    if (!resp.ok) {
      const text = await resp.text();
      let msg = `Request failed (${resp.status})`;
      try {
        const parsed = JSON.parse(text) as { error?: string };
        if (parsed.error) msg = parsed.error;
      } catch {
        if (text) msg = text;
      }
      throw new Error(msg);
    }

    if (!resp.body) {
      throw new Error('Streaming response unavailable.');
    }

    const reader = resp.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let finalResult: AgentApiResponse | null = null;
    let streamError: string | null = null;

    const processBlock = (block: string) => {
      const lines = block.split('\n');
      let eventName = 'message';
      const dataLines: string[] = [];
      for (const line of lines) {
        if (line.startsWith('event:')) {
          eventName = line.slice(6).trim();
        } else if (line.startsWith('data:')) {
          dataLines.push(line.slice(5).trim());
        }
      }
      if (dataLines.length === 0) return;
      const rawData = dataLines.join('\n');
      try {
        const parsed = JSON.parse(rawData);
        if (eventName === 'progress') {
          resetProgressTimer();
          if (onProgress) onProgress(parsed as AgentStreamProgress);
        } else if (eventName === 'complete') {
          resetProgressTimer();
          finalResult = parsed as AgentApiResponse;
        } else if (eventName === 'error') {
          resetProgressTimer();
          streamError = (parsed as { error?: string })?.error || 'Live agent stream failed.';
        }
      } catch {
        // ignore non-JSON keepalive frames
      }
    };

    try {
      while (true) {
        resetReadTimer();
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        let idx: number;
        while ((idx = buffer.indexOf('\n\n')) !== -1) {
          const block = buffer.slice(0, idx).trim();
          buffer = buffer.slice(idx + 2);
          if (block) processBlock(block);
        }
      }
      if (buffer.trim()) {
        processBlock(buffer.trim());
      }
    } finally {
      reader.releaseLock();
    }

    if (streamError) {
      throw new Error(streamError);
    }
    if (!finalResult) {
      throw new Error('Live stream ended before completing the workflow turn.');
    }
    return finalResult;
  } catch (err) {
    if (abortedByUser || signal?.aborted) {
      const abortErr = new Error('Automation stopped.');
      abortErr.name = 'AbortError';
      throw abortErr;
    }
    if (timedOutReason) {
      throw new Error(timedOutReason);
    }
    throw err;
  } finally {
    clearTimers();
    if (signal) {
      signal.removeEventListener('abort', onExternalAbort);
    }
  }
}

export async function runAgentServer(payload: Record<string, unknown>) {
  return apiFetch<AgentApiResponse>('/api/agent/run', { method: 'POST', body: JSON.stringify(payload) });
}

export async function runAgentStreamServer(
  payload: Record<string, unknown>,
  onProgress?: (ev: AgentStreamProgress) => void,
  signal?: AbortSignal
) {
  return streamAgentEndpoint('/api/agent/run-stream', payload, onProgress, signal);
}

export async function resumeAgentServer(payload: Record<string, unknown>) {
  return apiFetch<AgentApiResponse>('/api/agent/resume', { method: 'POST', body: JSON.stringify(payload) });
}

export async function resumeAgentStreamServer(
  payload: Record<string, unknown>,
  onProgress?: (ev: AgentStreamProgress) => void,
  signal?: AbortSignal
) {
  return streamAgentEndpoint('/api/agent/resume-stream', payload, onProgress, signal);
}

export async function testCdpConnectionServer(cdpUrl: string) {
  return apiFetch<{ ok: true; version: string }>('/api/integrations/test-cdp', {
    method: 'POST',
    body: JSON.stringify({ cdpUrl }),
  });
}

export async function startBrowserSessionServer(payload: {
  workflowId?: string;
  studentId?: string;
  initialUrl?: string;
  allowedDomains?: string[];
  cdpUrl?: string;
}) {
  return apiFetch<{
    sessionId: string;
    status: string;
    runtimeMode?: 'cloud_chromium' | 'remote_cdp';
    url: string;
    title: string;
  }>('/api/browser/sessions', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function controlBrowserServer(sessionId: string, action: string, extra: Record<string, unknown> = {}) {
  return apiFetch<{ ok: boolean; status?: string; url?: string; title?: string; screenshotUrl?: string }>(
    `/api/browser/sessions/${encodeURIComponent(sessionId)}/control`,
    { method: 'POST', body: JSON.stringify({ action, ...extra }) }
  );
}

export async function sendManualInputServer(sessionId: string, payload: Record<string, unknown>) {
  return apiFetch<{ ok: boolean }>(`/api/browser/sessions/${encodeURIComponent(sessionId)}/manual-input`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function fetchAuthenticatedBlobUrl(downloadUrl: string, forceDownload = false): Promise<string> {
  const token = await getAuthToken();
  const sep = downloadUrl.includes('?') ? '&' : '?';
  const target = forceDownload ? `${downloadUrl}${sep}download=1` : downloadUrl;
  const resp = await fetch(target, { headers: { Authorization: `Bearer ${token}` } });
  if (!resp.ok) throw new Error('Unable to download file.');
  const blob = await resp.blob();
  return URL.createObjectURL(blob);
}
