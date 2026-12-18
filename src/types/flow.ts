export type NavSection =
  | 'workspace'
  | 'dashboard'
  | 'students'
  | 'active_workflows'
  | 'workflow_history'
  | 'documents'
  | 'browser_sessions'
  | 'activity_logs'
  | 'settings'
  | 'integrations';

export type WorkflowState =
  | 'idle'
  | 'understanding_request'
  | 'planning'
  | 'collecting_information'
  | 'extracting_documents'
  | 'opening_website'
  | 'navigating'
  | 'authentication_required'
  | 'filling_form'
  | 'validating_information'
  | 'awaiting_user_input'
  | 'awaiting_approval'
  | 'submitting'
  | 'verifying_submission'
  | 'generating_invoice'
  | 'downloading_file'
  | 'completed'
  | 'failed'
  | 'paused'
  | 'cancelled';

export const DEFAULT_UNIVERSITY_STAGES = [
  'Student Information Collection',
  'Document Upload',
  'Document Extraction (OCR)',
  'Application Portal Discovery',
  'Application Form Completion',
  'Application Review',
  'Application Submission',
  'Acceptance Fee Invoice',
  'School Fees Invoice',
  'Payment Verification',
  'Student Verification',
  'Final Report',
];

export interface UserProfile {
  uid: string;
  displayName: string;
  email: string;
  photoURL?: string;
  organization?: string;
  theme: 'light' | 'dark';
  autonomyMode: 'balanced' | 'supervised' | 'strict';
  allowedDomains?: string[];
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface StudentRecord {
  id: string;
  ownerId: string;
  fullName: string;
  surname?: string;
  firstName?: string;
  middleName?: string;
  dob?: string;
  gender?: string;
  email?: string;
  phone?: string;
  stateOfOrigin?: string;
  lga?: string;
  programme?: string;
  jambRegNo?: string;
  examNumber?: string;
  examYear?: string;
  universityUrl?: string;
  applicationRef?: string;
  portalUsername?: string;
  status: 'draft' | 'in_progress' | 'submitted' | 'invoiced' | 'verified';
  notes?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ConversationRecord {
  id: string;
  ownerId: string;
  title: string;
  studentId?: string;
  activeWorkflowId?: string;
  targetUrl?: string;
  lastMessagePreview?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface MessageRecord {
  id: string;
  ownerId: string;
  conversationId: string;
  workflowId?: string;
  role: 'user' | 'assistant' | 'system';
  content: string;
  attachmentIds?: string[];
  approvalId?: string;
  planSteps?: string[];
  createdAt?: unknown;
}

export interface WorkflowRecord {
  id: string;
  ownerId: string;
  studentId?: string;
  conversationId?: string;
  title: string;
  instruction?: string;
  targetUrl?: string;
  state: WorkflowState;
  currentStage?: string;
  stages?: string[];
  completedStages?: string[];
  missingFields?: string[];
  browserSessionId?: string;
  applicationRef?: string;
  confirmationMessage?: string;
  lastError?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface WorkflowStepRecord {
  id: string;
  ownerId: string;
  workflowId: string;
  studentId?: string;
  toolName: string;
  summary: string;
  url?: string;
  status: 'running' | 'succeeded' | 'paused' | 'failed';
  createdAt?: unknown;
}

export interface BrowserSessionRecord {
  id: string;
  ownerId: string;
  workflowId?: string;
  studentId?: string;
  currentUrl?: string;
  pageTitle?: string;
  status: 'active' | 'paused' | 'manual' | 'closed' | 'error';
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface UploadedDocumentRecord {
  id: string;
  ownerId: string;
  studentId?: string;
  workflowId?: string;
  fileName: string;
  storedName: string;
  mimeType: string;
  sizeBytes: number;
  documentType?: string;
  variant: 'original' | 'processed';
  originalDocumentId?: string;
  width?: number;
  height?: number;
  downloadUrl: string;
  createdAt?: unknown;
}

export interface ExtractedInfoRecord {
  id: string;
  ownerId: string;
  studentId?: string;
  documentId: string;
  workflowId?: string;
  documentType: string;
  confidence: 'high' | 'medium' | 'low';
  extractedData?: Record<string, unknown>;
  unclearFields?: string[];
  conflicts?: string[];
  verified: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface GeneratedFileRecord {
  id: string;
  ownerId: string;
  studentId?: string;
  workflowId?: string;
  fileName: string;
  storedName: string;
  mimeType: string;
  sizeBytes: number;
  sourceUrl?: string;
  category: 'invoice' | 'receipt' | 'application_preview' | 'admission_letter' | 'other';
  downloadUrl: string;
  createdAt?: unknown;
}

export interface InvoiceRecord {
  id: string;
  ownerId: string;
  studentId?: string;
  workflowId?: string;
  invoiceNumber: string;
  feeType: string;
  academicSession?: string;
  amount?: string;
  portalUrl?: string;
  status: 'generated' | 'verified' | 'paid';
  fileId?: string;
  downloadUrl: string;
  createdAt?: unknown;
}

export interface ApprovalRecord {
  id: string;
  ownerId: string;
  workflowId: string;
  studentId?: string;
  conversationId?: string;
  approvalType: 'missing_info' | 'conflict' | 'application_ready' | 'next_stage' | 'auth_or_captcha' | 'payment_gate';
  title: string;
  description: string;
  previewSummary?: Record<string, string>;
  screenshotUrl?: string;
  options?: string[];
  status: 'pending' | 'resolved' | 'cancelled';
  decision?: string;
  decisionNote?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ActivityLogRecord {
  id: string;
  ownerId: string;
  workflowId?: string;
  studentId?: string;
  website?: string;
  action: string;
  result: string;
  approvalStatus?: string;
  workflowStatus: string;
  errorDetails?: string;
  downloadedFile?: string;
  createdAt?: unknown;
}

export interface IntegrationRecord {
  id: string;
  ownerId: string;
  name: string;
  type: 'remote_cdp' | 'university_portal' | 'webhook' | 'storage';
  endpointUrl: string;
  enabled: boolean;
  notes?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface SecureCredentialRecord {
  id: string;
  ownerId: string;
  studentId?: string;
  label: string;
  portalDomain: string;
  username: string;
  encryptedSecret: string;
  iv: string;
  authTag: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface AgentApiResponse {
  reply: string;
  workflowState: WorkflowState;
  currentStage: string;
  planSteps: string[];
  workflowTitle: string;
  targetUrl: string;
  sessionId?: string;
  extractedStudent: Partial<StudentRecord>;
  toolTrace: Array<{
    toolName: string;
    summary: string;
    url: string;
    status: 'succeeded' | 'paused' | 'failed';
  }>;
  pendingApproval?: {
    approvalType: ApprovalRecord['approvalType'];
    title: string;
    description: string;
    options: string[];
    previewSummary?: Record<string, string>;
    screenshotUrl?: string;
  };
  processedImages: Array<{
    storedName: string;
    originalName: string;
    mimeType: string;
    sizeBytes: number;
    width?: number;
    height?: number;
    downloadUrl: string;
    originalDocumentId: string;
  }>;
  downloadedFiles: Array<{
    storedName: string;
    originalName: string;
    mimeType: string;
    sizeBytes: number;
    sourceUrl: string;
    category: GeneratedFileRecord['category'];
    downloadUrl: string;
  }>;
  detectedApplicationRef?: string;
  detectedConfirmationMessage?: string;
  detectedInvoice?: {
    invoiceNumber: string;
    feeType: string;
    academicSession: string;
    amount: string;
    portalUrl: string;
    downloadUrl: string;
    fileName: string;
  };
  missingFields: string[];
}
