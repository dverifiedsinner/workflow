import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  Eye,
  FileImage,
  FileText,
  Globe,
  Loader2,
  Mic,
  MicOff,
  Paperclip,
  Plus,
  RotateCcw,
  ScanText,
  Send,
  SlidersHorizontal,
  Square,
  UserCheck,
  X,
} from 'lucide-react';
import {
  addActivityLog,
  addMessage,
  addWorkflowStep,
  createApproval,
  createConversation,
  createWorkflow,
  extractDocumentServer,
  fetchAuthenticatedBlobUrl,
  formatTimestamp,
  isAbortError,
  prepareImageServer,
  resolveApproval,
  resumeAgentStreamServer,
  runAgentStreamServer,
  saveExtractedInfo,
  saveGeneratedFile,
  saveInvoice,
  saveStudent,
  saveUploadedDocument,
  updateConversation,
  updateWorkflow,
  uploadFilesToServer,
  upsertBrowserSessionRecord,
  type AgentStreamProgress,
} from '../lib/flowDb';
import {
  DEFAULT_UNIVERSITY_STAGES,
  type AgentApiResponse,
  type ApprovalRecord,
  type ConversationRecord,
  type ExtractedInfoRecord,
  type GeneratedFileRecord,
  type IntegrationRecord,
  type MessageRecord,
  type SecureCredentialRecord,
  type StudentRecord,
  type UploadedDocumentRecord,
  type UserProfile,
  type WorkflowRecord,
} from '../types/flow';
import { ApprovalCard } from './ApprovalCard';
import { LiveBrowserPanel } from './LiveBrowserPanel';

interface AIWorkspaceProps {
  uid: string;
  userProfile: UserProfile | null;
  conversations: ConversationRecord[];
  activeConversationId: string | null;
  messages: MessageRecord[];
  students: StudentRecord[];
  activeStudentId: string | null;
  workflows: WorkflowRecord[];
  activeWorkflowId: string | null;
  approvals: ApprovalRecord[];
  uploadedDocs: UploadedDocumentRecord[];
  extractedInfos: ExtractedInfoRecord[];
  generatedFiles: GeneratedFileRecord[];
  credentials: SecureCredentialRecord[];
  cdpIntegrations: IntegrationRecord[];
  portalBookmarks: IntegrationRecord[];
  selectedCdpUrl: string;
  onSelectCdpUrl: (url: string) => void;
  activeSessionId: string | null;
  onSelectConversation: (convId: string) => void;
  onNewTask: () => void;
  onSelectStudent: (studentId: string | null) => void;
  onSessionChange: (sessionId: string | null) => void;
  onWorkflowSelect: (workflowId: string | null) => void;
  onRefreshData: () => Promise<void>;
  onPreviewFile: (file: { fileName: string; mimeType: string; downloadUrl: string; sizeBytes?: number }) => void;
  onNotify: (msg: string, tone?: 'info' | 'success' | 'error') => void;
}

const STARTER_PROMPTS = [
  {
    label: 'Live University Admission Portal',
    text: 'Open the university website in the URL bar, locate the undergraduate admissions portal, inspect all mandatory form fields, fill the form using the selected student profile and uploaded documents, resize the passport photo if required, and pause at the review screen for my approval before final submission.',
  },
  {
    label: 'Verify Documents & Missing Fields',
    text: 'Inspect the admission portal form at the URL above, cross-check every required field against the selected student record and uploaded O\'Level / JAMB documents, pause immediately if any mandatory field is missing or conflicts with the document, and ask me how to proceed.',
  },
  {
    label: 'Portal Login & Fee Invoice PDF',
    text: 'Open the student portal URL above, log in using the saved encrypted portal credentials (or pause for Manual Takeover if CAPTCHA/OTP appears), navigate to the fee payment section, generate the current session School Fees invoice, download the official PDF, and attach it here.',
  },
];

export function AIWorkspace({
  uid,
  userProfile,
  conversations,
  activeConversationId,
  messages,
  students,
  activeStudentId,
  workflows,
  activeWorkflowId,
  approvals,
  uploadedDocs,
  extractedInfos,
  generatedFiles,
  credentials,
  cdpIntegrations,
  portalBookmarks,
  selectedCdpUrl,
  onSelectCdpUrl,
  activeSessionId,
  onSelectConversation,
  onNewTask,
  onSelectStudent,
  onSessionChange,
  onWorkflowSelect,
  onRefreshData,
  onPreviewFile,
  onNotify,
}: AIWorkspaceProps) {
  const [promptInput, setPromptInput] = useState('');
  const [targetUrlInput, setTargetUrlInput] = useState('');
  const [activeBrowserUrl, setActiveBrowserUrl] = useState('');
  const [isDragging, setIsDragging] = useState(false);
  const [running, setRunning] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [livePlanSteps, setLivePlanSteps] = useState<string[]>([]);
  const [liveEvents, setLiveEvents] = useState<AgentStreamProgress[]>([]);
  const [lastRunError, setLastRunError] = useState<{
    message: string;
    instruction: string;
    targetUrl: string;
    isQuotaError: boolean;
  } | null>(null);
  const [uploading, setUploading] = useState(false);
  const [listening, setListening] = useState(false);
  const [browserExpanded, setBrowserExpanded] = useState(false);
  const [mobilePane, setMobilePane] = useState<'chat' | 'browser'>('chat');
  const [stagedDocIds, setStagedDocIds] = useState<string[]>([]);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const recognitionRef = useRef<{ stop: () => void } | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);

  useEffect(() => {
    if (!running) {
      setElapsedSec(0);
      return;
    }
    const started = Date.now();
    const timer = setInterval(() => {
      setElapsedSec(Math.floor((Date.now() - started) / 1000));
    }, 1000);
    return () => clearInterval(timer);
  }, [running]);

  useEffect(() => {
    return () => {
      abortControllerRef.current?.abort();
    };
  }, []);

  const handleStopExecution = () => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }
  };

  const activeWorkflow = useMemo(
    () => workflows.find((w) => w.id === activeWorkflowId) || null,
    [workflows, activeWorkflowId]
  );

  const activeStudent = useMemo(
    () => students.find((s) => s.id === activeStudentId) || null,
    [students, activeStudentId]
  );

  const approvalMap = useMemo(() => {
    const map = new Map<string, ApprovalRecord>();
    for (const a of approvals) map.set(a.id, a);
    return map;
  }, [approvals]);

  const fileLookup = useMemo(() => {
    const map = new Map<string, { fileName: string; mimeType: string; downloadUrl: string; sizeBytes: number; badge: string }>();
    for (const d of uploadedDocs) {
      map.set(d.id, {
        fileName: d.fileName,
        mimeType: d.mimeType,
        downloadUrl: d.downloadUrl,
        sizeBytes: d.sizeBytes,
        badge: d.variant === 'processed' ? 'Prepared' : 'Uploaded',
      });
    }
    for (const g of generatedFiles) {
      map.set(g.id, {
        fileName: g.fileName,
        mimeType: g.mimeType,
        downloadUrl: g.downloadUrl,
        sizeBytes: g.sizeBytes,
        badge: g.category === 'invoice' ? 'Invoice PDF' : 'Downloaded',
      });
    }
    return map;
  }, [uploadedDocs, generatedFiles]);

  const studentDocs = useMemo(() => {
    if (activeStudentId) {
      return uploadedDocs.filter((d) => d.studentId === activeStudentId || stagedDocIds.includes(d.id));
    }
    return uploadedDocs.filter((d) => stagedDocIds.includes(d.id));
  }, [uploadedDocs, activeStudentId, stagedDocIds]);

  const handleFilesSelected = async (fileList: FileList | File[]) => {
    const files = Array.from(fileList);
    if (files.length === 0) return;
    setUploading(true);
    try {
      const uploaded = await uploadFilesToServer(files);
      const newIds: string[] = [];
      for (const f of uploaded.files) {
        const savedDoc = await saveUploadedDocument(uid, {
          studentId: activeStudentId || undefined,
          workflowId: activeWorkflowId || undefined,
          fileName: f.fileName,
          storedName: f.storedName,
          mimeType: f.mimeType,
          sizeBytes: f.sizeBytes,
          documentType: f.mimeType.startsWith('image/') ? 'Image / Passport' : 'Document',
          variant: 'original',
          width: f.width,
          height: f.height,
          downloadUrl: f.downloadUrl,
        });
        newIds.push(savedDoc.id);

        // Automatically run Gemini multimodal OCR on uploaded images & PDFs
        if (f.mimeType.startsWith('image/') || f.mimeType === 'application/pdf') {
          try {
            const ocrRes = await extractDocumentServer({
              storedName: f.storedName,
              bucket: 'uploads',
              mimeType: f.mimeType,
              fileName: f.fileName,
              existingStudent: activeStudent || undefined,
            });
            await saveExtractedInfo(uid, {
              studentId: activeStudentId || undefined,
              documentId: savedDoc.id,
              workflowId: activeWorkflowId || undefined,
              documentType: ocrRes.extracted.document_type,
              confidence: ocrRes.extracted.confidence,
              extractedData: ocrRes.extracted as unknown as Record<string, unknown>,
              unclearFields: ocrRes.extracted.unclear_fields,
              conflicts: ocrRes.extracted.conflicts,
              verified: false,
            });
          } catch {
            // keep upload even if OCR fails on an unsupported image
          }
        }
      }
      setStagedDocIds((prev) => Array.from(new Set([...prev, ...newIds])));
      await onRefreshData();
      onNotify(`Uploaded and analyzed ${files.length} document(s).`, 'success');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'File upload failed.', 'error');
    } finally {
      setUploading(false);
    }
  };

  const handlePrepareImage = async (docItem: UploadedDocumentRecord) => {
    setUploading(true);
    try {
      const processed = await prepareImageServer({
        storedName: docItem.storedName,
        originalFileName: docItem.fileName,
        targetWidth: 300,
        targetHeight: 300,
        maxSizeKb: 50,
        format: 'jpeg',
      });
      const saved = await saveUploadedDocument(uid, {
        studentId: docItem.studentId || activeStudentId || undefined,
        workflowId: activeWorkflowId || undefined,
        fileName: processed.fileName,
        storedName: processed.storedName,
        mimeType: processed.mimeType,
        sizeBytes: processed.sizeBytes,
        documentType: 'Prepared Passport Photo',
        variant: 'processed',
        originalDocumentId: docItem.id,
        width: processed.width,
        height: processed.height,
        downloadUrl: processed.downloadUrl,
      });
      setStagedDocIds((prev) => Array.from(new Set([...prev, saved.id])));
      await onRefreshData();
      onNotify(
        `Prepared ${processed.fileName} (${processed.width}x${processed.height}px, ${Math.ceil(processed.sizeBytes / 1024)} KB). Original preserved.`,
        'success'
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Image preparation failed.', 'error');
    } finally {
      setUploading(false);
    }
  };

  const handleToggleVoice = () => {
    if (listening) {
      recognitionRef.current?.stop();
      setListening(false);
      return;
    }
    const SpeechRec =
      (window as unknown as { SpeechRecognition?: new () => unknown; webkitSpeechRecognition?: new () => unknown })
        .SpeechRecognition ||
      (window as unknown as { webkitSpeechRecognition?: new () => unknown }).webkitSpeechRecognition;
    if (!SpeechRec) {
      onNotify('Voice input is not supported by this browser.', 'error');
      return;
    }
    const recognition = new SpeechRec() as {
      lang: string;
      interimResults: boolean;
      onresult: (ev: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void;
      onerror: () => void;
      onend: () => void;
      start: () => void;
      stop: () => void;
    };
    recognition.lang = 'en-US';
    recognition.interimResults = false;
    recognition.onresult = (ev) => {
      const transcript = ev.results[0]?.[0]?.transcript || '';
      if (transcript) {
        setPromptInput((prev) => (prev ? `${prev} ${transcript}` : transcript));
      }
    };
    recognition.onerror = () => setListening(false);
    recognition.onend = () => setListening(false);
    recognitionRef.current = recognition;
    setListening(true);
    recognition.start();
  };

  const persistAgentResult = async (
    result: AgentApiResponse,
    convId: string,
    workflowId: string,
    studentId?: string
  ) => {
    let resolvedStudentId = studentId;

    // Auto-create or update isolated Student record when student details are extracted
    const ext = result.extractedStudent || {};
    const inferredFullName =
      ext.fullName ||
      [ext.surname, ext.firstName, ext.middleName].filter(Boolean).join(' ').trim();

    if (inferredFullName || result.detectedApplicationRef) {
      const existingStudent = students.find(
        (s) =>
          s.id === resolvedStudentId ||
          (inferredFullName && s.fullName.toLowerCase() === inferredFullName.toLowerCase())
      );
      const savedStu = await saveStudent(
        uid,
        {
          ...(existingStudent || {}),
          ...ext,
          fullName: existingStudent?.fullName || inferredFullName || 'Student Applicant',
          applicationRef: result.detectedApplicationRef || ext.applicationRef || existingStudent?.applicationRef,
          universityUrl: result.targetUrl || existingStudent?.universityUrl,
          status: result.detectedInvoice
            ? 'invoiced'
            : result.detectedApplicationRef
              ? 'submitted'
              : existingStudent?.status || 'in_progress',
        },
        existingStudent?.id
      );
      resolvedStudentId = savedStu.id;
      onSelectStudent(savedStu.id);
    }

    // Save any newly processed images (sharp-resized passports)
    for (const img of result.processedImages || []) {
      await saveUploadedDocument(uid, {
        studentId: resolvedStudentId,
        workflowId,
        fileName: img.originalName,
        storedName: img.storedName,
        mimeType: img.mimeType,
        sizeBytes: img.sizeBytes,
        documentType: 'Prepared Passport Photo',
        variant: 'processed',
        originalDocumentId: img.originalDocumentId,
        width: img.width,
        height: img.height,
        downloadUrl: img.downloadUrl,
      });
    }

    // Save real downloaded files (PDF invoices, acknowledgement slips)
    const deliveredFileIds: string[] = [];
    for (const dl of result.downloadedFiles || []) {
      const gen = await saveGeneratedFile(uid, {
        studentId: resolvedStudentId,
        workflowId,
        fileName: dl.originalName,
        storedName: dl.storedName,
        mimeType: dl.mimeType,
        sizeBytes: dl.sizeBytes,
        sourceUrl: dl.sourceUrl,
        category: dl.category || 'other',
        downloadUrl: dl.downloadUrl,
      });
      deliveredFileIds.push(gen.id);

      await addActivityLog(uid, {
        workflowId,
        studentId: resolvedStudentId,
        website: dl.sourceUrl,
        action: 'Downloaded Portal File',
        result: `Saved ${dl.originalName} (${Math.ceil(dl.sizeBytes / 1024)} KB)`,
        workflowStatus: result.workflowState,
        downloadedFile: dl.originalName,
      });
    }

    // Save verified invoice record if extracted + downloaded
    if (result.detectedInvoice) {
      await saveInvoice(uid, {
        studentId: resolvedStudentId,
        workflowId,
        invoiceNumber: result.detectedInvoice.invoiceNumber,
        feeType: result.detectedInvoice.feeType,
        academicSession: result.detectedInvoice.academicSession,
        amount: result.detectedInvoice.amount,
        portalUrl: result.detectedInvoice.portalUrl,
        status: 'generated',
        fileId: deliveredFileIds[0],
        downloadUrl: result.detectedInvoice.downloadUrl,
      });
    }

    // Persist tool steps & audit logs
    for (const step of result.toolTrace || []) {
      await addWorkflowStep(uid, {
        workflowId,
        studentId: resolvedStudentId,
        toolName: step.toolName,
        summary: step.summary,
        url: step.url,
        status: step.status,
      });
    }

    await addActivityLog(uid, {
      workflowId,
      studentId: resolvedStudentId,
      website: result.targetUrl,
      action: result.currentStage || result.workflowTitle,
      result: result.reply.slice(0, 400),
      approvalStatus: result.pendingApproval ? 'pending' : 'none',
      workflowStatus: result.workflowState,
    });

    // Save browser session reference
    if (result.sessionId) {
      onSessionChange(result.sessionId);
      await upsertBrowserSessionRecord(uid, result.sessionId, {
        workflowId,
        studentId: resolvedStudentId,
        currentUrl: result.targetUrl,
        pageTitle: result.workflowTitle,
        status: result.pendingApproval ? 'paused' : 'active',
      });
    }

    // Create interactive Approval record if FLOW paused for human decision
    let createdApprovalId: string | undefined;
    if (result.pendingApproval) {
      const apr = await createApproval(uid, {
        workflowId,
        studentId: resolvedStudentId,
        conversationId: convId,
        approvalType: result.pendingApproval.approvalType,
        title: result.pendingApproval.title,
        description: result.pendingApproval.description,
        previewSummary: result.pendingApproval.previewSummary,
        screenshotUrl: result.pendingApproval.screenshotUrl,
        options: result.pendingApproval.options,
      });
      createdApprovalId = apr.id;
    }

    // Update persistent workflow record
    await updateWorkflow(workflowId, {
      title: result.workflowTitle || activeWorkflow?.title || 'Administrative Workflow',
      studentId: resolvedStudentId,
      targetUrl: result.targetUrl || activeWorkflow?.targetUrl,
      state: result.workflowState,
      currentStage: result.currentStage,
      missingFields: result.missingFields,
      browserSessionId: result.sessionId || activeWorkflow?.browserSessionId,
      applicationRef: result.detectedApplicationRef || activeWorkflow?.applicationRef,
      confirmationMessage: result.detectedConfirmationMessage || activeWorkflow?.confirmationMessage,
    });

    // Save assistant message with plan steps, approval link, and real downloadable file attachments
    await addMessage(uid, {
      conversationId: convId,
      workflowId,
      role: 'assistant',
      content: result.reply,
      attachmentIds: deliveredFileIds.length > 0 ? deliveredFileIds : undefined,
      approvalId: createdApprovalId,
      planSteps: result.planSteps?.length ? result.planSteps : undefined,
    });

    await updateConversation(convId, {
      title: result.workflowTitle || undefined,
      studentId: resolvedStudentId,
      activeWorkflowId: workflowId,
      targetUrl: result.targetUrl || undefined,
      lastMessagePreview: result.reply.slice(0, 140),
    });

    await onRefreshData();
  };

  const handleSendInstruction = async (overrideText?: string, overrideUrl?: string) => {
    const text = (overrideText ?? promptInput).trim();
    const explicitUrl = (overrideUrl ?? targetUrlInput).trim();
    const effectiveUrl = explicitUrl || activeBrowserUrl.trim();
    if (!text || running) return;

    const controller = new AbortController();
    abortControllerRef.current = controller;

    setRunning(true);
    setLastRunError(null);
    setPromptInput('');

    let wfId = activeWorkflowId;

    try {
      // 1. Ensure conversation exists
      let convId = activeConversationId;
      if (!convId) {
        const createdConv = await createConversation(uid, text.slice(0, 60), {
          studentId: activeStudentId || undefined,
          targetUrl: effectiveUrl || undefined,
        });
        convId = createdConv.id;
        onSelectConversation(convId);
      }

      // 2. Ensure workflow exists (or continue existing active workflow)
      if (!wfId) {
        const wf = await createWorkflow(uid, {
          studentId: activeStudentId || undefined,
          conversationId: convId,
          title: text.slice(0, 72),
          instruction: text,
          targetUrl: effectiveUrl || undefined,
          state: 'understanding_request',
          currentStage: 'Understanding Request',
          stages: DEFAULT_UNIVERSITY_STAGES,
          completedStages: [],
        });
        wfId = wf.id;
        onWorkflowSelect(wfId);
      } else {
        await updateWorkflow(wfId, { state: 'understanding_request', instruction: text });
      }

      // 3. Persist user message with staged uploaded attachments
      await addMessage(uid, {
        conversationId: convId,
        workflowId: wfId,
        role: 'user',
        content: text,
        attachmentIds: stagedDocIds.length > 0 ? stagedDocIds : undefined,
      });
      await updateConversation(convId, {
        activeWorkflowId: wfId,
        targetUrl: effectiveUrl || undefined,
        lastMessagePreview: text.slice(0, 140),
      });
      await onRefreshData();

      // 4. Gather isolated student documents & OCR data for this workflow
      const relevantDocs = studentDocs.map((d) => ({
        id: d.id,
        fileName: d.fileName,
        storedName: d.storedName,
        bucket: d.variant === 'processed' ? ('processed' as const) : ('uploads' as const),
        mimeType: d.mimeType,
        documentType: d.documentType,
        sizeBytes: d.sizeBytes,
        width: d.width,
        height: d.height,
      }));
      const relevantExtracted = extractedInfos
        .filter((e) => relevantDocs.some((d) => d.id === e.documentId))
        .map((e) => ({ fileName: e.documentType, data: e.extractedData || {} }));

      // 5. Execute real-time streaming Gemini + Playwright agent loop on backend
      setLivePlanSteps([]);
      setLiveEvents([]);

      const handleLiveProgress = (ev: AgentStreamProgress) => {
        if (ev.type === 'plan' && ev.planSteps?.length) {
          setLivePlanSteps(ev.planSteps);
        }
        if (ev.type === 'session' && ev.sessionId) {
          onSessionChange(ev.sessionId);
        }
        if (ev.url) {
          setActiveBrowserUrl(ev.url);
        }
        setLiveEvents((prev) => [...prev.slice(-24), ev]);
      };

      const result = await runAgentStreamServer(
        {
          instruction: text,
          targetUrl: effectiveUrl,
          sessionId: activeSessionId || activeWorkflow?.browserSessionId,
          workflowId: wfId,
          cdpUrl: selectedCdpUrl || undefined,
          student: activeStudent || undefined,
          uploadedDocs: relevantDocs,
          extractedInfo: relevantExtracted,
          credentials: credentials.map((c) => ({
            id: c.id,
            label: c.label,
            portalDomain: c.portalDomain,
            username: c.username,
            encryptedSecret: c.encryptedSecret,
            iv: c.iv,
            authTag: c.authTag,
          })),
          allowedDomains: userProfile?.allowedDomains || [],
          autonomyMode: userProfile?.autonomyMode || 'balanced',
          conversationHistory: messages.slice(-6).map((m) => ({ role: m.role, content: m.content })),
        },
        handleLiveProgress,
        controller.signal
      );

      setStagedDocIds([]);
      await persistAgentResult(result, convId, wfId, activeStudentId || undefined);
    } catch (err) {
      if (isAbortError(err) || controller.signal.aborted) {
        onNotify('Automation stopped.', 'info');
        if (wfId) {
          await updateWorkflow(wfId, { state: 'paused', currentStage: 'Stopped by user' }).catch(() => undefined);
        }
      } else {
        const msg = err instanceof Error ? err.message : 'Agent execution error.';
        const isQuotaError = /429|quota|rate limit|api key|limit reached|resource_exhausted/i.test(msg);
        setLastRunError({
          message: msg,
          instruction: text,
          targetUrl: effectiveUrl,
          isQuotaError,
        });
        onNotify(msg, 'error');
        if (wfId) {
          await updateWorkflow(wfId, { state: 'failed', lastError: msg }).catch(() => undefined);
        }
      }
    } finally {
      if (abortControllerRef.current === controller) {
        abortControllerRef.current = null;
      }
      setRunning(false);
      setLivePlanSteps([]);
      setLiveEvents([]);
    }
  };

  const handleApprovalDecision = async (approval: ApprovalRecord, decision: string, note?: string) => {
    if (running) return;
    const controller = new AbortController();
    abortControllerRef.current = controller;

    setRunning(true);
    setLastRunError(null);
    setLivePlanSteps([]);
    setLiveEvents([]);

    const resumeInstruction = activeWorkflow?.instruction || `Resume workflow after ${decision}`;
    const resumeTargetUrl = activeWorkflow?.targetUrl || targetUrlInput || activeBrowserUrl;

    try {
      const isCancel = /^cancel$/i.test(decision.trim());
      await resolveApproval(approval.id, decision, note, isCancel);

      const convId = approval.conversationId || activeConversationId;
      if (convId) {
        await addMessage(uid, {
          conversationId: convId,
          workflowId: approval.workflowId,
          role: 'user',
          content: note ? `Approval decision: ${decision} — ${note}` : `Approval decision: ${decision}`,
        });
      }

      const relevantDocs = studentDocs.map((d) => ({
        id: d.id,
        fileName: d.fileName,
        storedName: d.storedName,
        bucket: d.variant === 'processed' ? ('processed' as const) : ('uploads' as const),
        mimeType: d.mimeType,
        documentType: d.documentType,
        sizeBytes: d.sizeBytes,
        width: d.width,
        height: d.height,
      }));
      const relevantExtracted = extractedInfos
        .filter((e) => relevantDocs.some((d) => d.id === e.documentId))
        .map((e) => ({ fileName: e.documentType, data: e.extractedData || {} }));

      const result = await resumeAgentStreamServer(
        {
          instruction: resumeInstruction,
          decision,
          note,
          approvalType: approval.approvalType,
          targetUrl: resumeTargetUrl,
          sessionId: activeSessionId || activeWorkflow?.browserSessionId,
          workflowId: approval.workflowId,
          cdpUrl: selectedCdpUrl || undefined,
          student: activeStudent || undefined,
          uploadedDocs: relevantDocs,
          extractedInfo: relevantExtracted,
          credentials: credentials.map((c) => ({
            id: c.id,
            label: c.label,
            portalDomain: c.portalDomain,
            username: c.username,
            encryptedSecret: c.encryptedSecret,
            iv: c.iv,
            authTag: c.authTag,
          })),
          allowedDomains: userProfile?.allowedDomains || [],
          autonomyMode: userProfile?.autonomyMode || 'balanced',
          conversationHistory: messages.slice(-6).map((m) => ({ role: m.role, content: m.content })),
        },
        (ev) => {
          if (ev.type === 'session' && ev.sessionId) onSessionChange(ev.sessionId);
          if (ev.url) setActiveBrowserUrl(ev.url);
          setLiveEvents((prev) => [...prev.slice(-24), ev]);
        },
        controller.signal
      );

      if (convId) {
        await persistAgentResult(result, convId, approval.workflowId, approval.studentId || activeStudentId || undefined);
      }
      onNotify(`Workflow resumed (${decision}).`, 'success');
    } catch (err) {
      if (isAbortError(err) || controller.signal.aborted) {
        onNotify('Automation stopped.', 'info');
      } else {
        const msg = err instanceof Error ? err.message : 'Failed to resume workflow.';
        const isQuotaError = /429|quota|rate limit|api key|limit reached|resource_exhausted/i.test(msg);
        setLastRunError({
          message: msg,
          instruction: resumeInstruction,
          targetUrl: resumeTargetUrl,
          isQuotaError,
        });
        onNotify(msg, 'error');
      }
    } finally {
      if (abortControllerRef.current === controller) {
        abortControllerRef.current = null;
      }
      setRunning(false);
      setLivePlanSteps([]);
      setLiveEvents([]);
    }
  };

  const handleDownloadDirect = async (downloadUrl: string, fileName: string) => {
    try {
      const url = await fetchAuthenticatedBlobUrl(downloadUrl, true);
      const a = document.createElement('a');
      a.href = url;
      a.download = fileName;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch {
      onNotify('Download failed.', 'error');
    }
  };

  return (
    <div className="flex flex-col h-full min-h-0">
      {/* Mobile Pane Toggle (Chat / Live Browser) */}
      <div className="lg:hidden flex items-center justify-between px-4 py-2 border-b border-slate-200/80 dark:border-slate-800/80 bg-white dark:bg-[#0E1729]">
        <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-900 rounded-xl">
          <button
            type="button"
            onClick={() => setMobilePane('chat')}
            className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap ${
              mobilePane === 'chat'
                ? 'bg-white dark:bg-[#17233B] text-slate-900 dark:text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            AI Command Centre
          </button>
          <button
            type="button"
            onClick={() => setMobilePane('browser')}
            className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap ${
              mobilePane === 'browser'
                ? 'bg-white dark:bg-[#17233B] text-slate-900 dark:text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            Live Browser {activeSessionId ? '(Active)' : ''}
          </button>
        </div>
      </div>

      {/* Main Split Workspace */}
      <div className="flex-1 flex min-h-0 overflow-hidden">
        {/* Left / Center Conversational Command Centre */}
        <div
          className={`${
            browserExpanded ? 'hidden' : mobilePane === 'browser' ? 'hidden lg:flex' : 'flex'
          } flex-col flex-1 min-w-0 min-h-0 bg-[#F8FAFC] dark:bg-[#070D19]`}
          onDragOver={(e) => {
            e.preventDefault();
            setIsDragging(true);
          }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setIsDragging(false);
            if (e.dataTransfer.files?.length) {
              void handleFilesSelected(e.dataTransfer.files);
            }
          }}
        >
          {/* Context Strip: Conversation Switcher + Student Isolation Selector */}
          <div className="px-4 py-2.5 bg-white/90 dark:bg-[#0E1729]/90 backdrop-blur-sm border-b border-slate-200/80 dark:border-slate-800/80 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2 min-w-0 flex-1">
              <select
                aria-label="Conversation History"
                value={activeConversationId || ''}
                onChange={(e) => {
                  if (e.target.value) onSelectConversation(e.target.value);
                }}
                className="text-xs font-medium bg-slate-50 dark:bg-[#091122] border border-slate-200 dark:border-slate-700/90 rounded-lg px-3 py-1.5 text-slate-800 dark:text-slate-100 max-w-[240px] truncate focus:outline-none focus:ring-2 focus:ring-blue-600/30"
              >
                <option value="">Current Workspace Thread</option>
                {conversations.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.title}
                  </option>
                ))}
              </select>

              <button
                type="button"
                onClick={() => {
                  setLastRunError(null);
                  onNewTask();
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-[#091122] border border-slate-200 dark:border-slate-700/90 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" />
                New Task
              </button>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <UserCheck className="w-3.5 h-3.5 text-slate-400" />
              <select
                aria-label="Isolated Student Context"
                value={activeStudentId || ''}
                onChange={(e) => onSelectStudent(e.target.value || null)}
                className="text-xs bg-slate-50 dark:bg-[#091122] border border-slate-200 dark:border-slate-700/90 rounded-lg px-3 py-1.5 text-slate-800 dark:text-slate-100 max-w-[210px] focus:outline-none focus:ring-2 focus:ring-blue-600/30"
              >
                <option value="">Auto-detect Student from Chat</option>
                {students.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.fullName} {s.programme ? `(${s.programme})` : ''}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Drag Overlay */}
          {isDragging && (
            <div className="mx-4 mt-3 p-4 rounded-xl border-2 border-dashed border-blue-500 bg-blue-50/90 dark:bg-blue-950/40 text-center text-xs font-medium text-blue-800 dark:text-blue-200">
              Drop student passport photographs, O&apos;Level results, JAMB slips, or PDFs to upload and extract automatically.
            </div>
          )}

          {/* Conversation Transcript */}
          <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-6 space-y-5">
            {messages.length === 0 && !running && !lastRunError ? (
              <div className="max-w-2xl mx-auto py-6 space-y-7">
                <div className="space-y-2.5">
                  <div className="flex items-center gap-2 text-xs font-medium text-blue-600 dark:text-blue-400">
                    <span>FLOW Command Centre</span>
                    <span aria-hidden="true">·</span>
                    <span>Live Portal Automation</span>
                  </div>
                  <h2 className="text-2xl sm:text-[1.75rem] font-bold tracking-tight text-slate-900 dark:text-white leading-tight">
                    Automate live university portals in real time
                  </h2>
                  <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                    Enter any public university portal <span className="font-mono text-xs text-slate-800 dark:text-slate-200">https://</span> URL, attach student documents, and watch FLOW navigate, extract OCR fields, prepare passport photos, and pause for your approval live.
                  </p>
                </div>

                {/* 3-Step Live Quick Start */}
                <div className="bg-white dark:bg-[#0E1729] border border-slate-200/80 dark:border-slate-800/80 rounded-2xl p-5 space-y-3.5 shadow-xs">
                  <div className="text-xs font-semibold text-slate-900 dark:text-white">How to launch a live workflow</div>
                  <div className="grid sm:grid-cols-3 gap-4 text-xs">
                    <div className="space-y-1">
                      <div className="font-semibold text-blue-600 dark:text-blue-400">01. Select Student &amp; Docs</div>
                      <p className="text-slate-500 dark:text-slate-400 leading-relaxed">
                        Choose a student above or drop their passport photo and O&apos;Level PDF for automatic extraction.
                      </p>
                    </div>
                    <div className="space-y-1">
                      <div className="font-semibold text-blue-600 dark:text-blue-400">02. Paste Portal URL</div>
                      <p className="text-slate-500 dark:text-slate-400 leading-relaxed">
                        Enter any public <span className="font-mono">https://</span> admissions or student portal URL below.
                      </p>
                    </div>
                    <div className="space-y-1">
                      <div className="font-semibold text-blue-600 dark:text-blue-400">03. Watch &amp; Approve</div>
                      <p className="text-slate-500 dark:text-slate-400 leading-relaxed">
                        Monitor every step live on the right. Use Manual Takeover for CAPTCHAs and approve before submit.
                      </p>
                    </div>
                  </div>
                </div>

                <div className="grid sm:grid-cols-3 gap-3.5">
                  {STARTER_PROMPTS.map((starter) => (
                    <button
                      key={starter.label}
                      type="button"
                      onClick={() => {
                        setPromptInput(starter.text);
                      }}
                      className="text-left p-4 rounded-2xl bg-white dark:bg-[#0E1729] border border-slate-200/80 dark:border-slate-800/80 hover:border-blue-500/80 dark:hover:border-blue-500/80 shadow-xs hover:shadow-sm transition-all space-y-1.5"
                    >
                      <div className="text-xs font-semibold text-slate-900 dark:text-white">{starter.label}</div>
                      <p className="text-xs text-slate-500 dark:text-slate-400 line-clamp-3 leading-relaxed">
                        {starter.text}
                      </p>
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              <div className="max-w-3xl mx-auto space-y-4">
                {messages.map((msg) => {
                  const isUser = msg.role === 'user';
                  const approval = msg.approvalId ? approvalMap.get(msg.approvalId) : undefined;
                  const attachments = (msg.attachmentIds || [])
                    .map((id) => ({ id, meta: fileLookup.get(id) }))
                    .filter((x) => Boolean(x.meta));

                  return (
                    <div key={msg.id} className={`flex ${isUser ? 'justify-end' : 'justify-start'}`}>
                      <div
                        className={`max-w-[92%] sm:max-w-[85%] rounded-2xl px-4 py-3.5 text-sm leading-relaxed ${
                          isUser
                            ? 'bg-blue-600 text-white shadow-sm shadow-blue-600/15'
                            : 'bg-white dark:bg-[#0E1729] border border-slate-200/80 dark:border-slate-800/80 text-slate-800 dark:text-slate-100 shadow-xs'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-4 text-[11px] mb-1.5 opacity-75">
                          <span className="font-medium">{isUser ? 'Administrator' : 'FLOW Assistant'}</span>
                          <span className="font-mono tabular-nums">{formatTimestamp(msg.createdAt)}</span>
                        </div>

                        <div className="whitespace-pre-wrap break-words">{msg.content}</div>

                        {/* Structured Execution Plan */}
                        {!isUser && msg.planSteps && msg.planSteps.length > 0 && (
                          <div className="mt-3 pt-3 border-t border-slate-200/80 dark:border-slate-800 space-y-1.5">
                            <div className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                              Execution Plan
                            </div>
                            <ol className="space-y-1">
                              {msg.planSteps.map((step, idx) => (
                                <li key={`${step}_${idx}`} className="flex items-start gap-2 text-xs text-slate-600 dark:text-slate-300">
                                  <CheckCircle2 className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400 mt-0.5 shrink-0" />
                                  <span>{step}</span>
                                </li>
                              ))}
                            </ol>
                          </div>
                        )}

                        {/* Real File Attachments (Uploaded & Downloaded PDFs) */}
                        {attachments.length > 0 && (
                          <div className="mt-3 space-y-2">
                            {attachments.map(({ id, meta }) => (
                              <div
                                key={id}
                                className={`flex items-center justify-between gap-3 px-3 py-2.5 rounded-xl border text-xs ${
                                  isUser
                                    ? 'bg-blue-700/60 border-blue-400/30 text-white'
                                    : 'bg-slate-50 dark:bg-[#091122] border-slate-200/80 dark:border-slate-700/80 text-slate-800 dark:text-slate-100'
                                }`}
                              >
                                <div className="flex items-center gap-2 min-w-0">
                                  {meta!.mimeType.startsWith('image/') ? (
                                    <FileImage className="w-4 h-4 shrink-0" />
                                  ) : (
                                    <FileText className="w-4 h-4 shrink-0" />
                                  )}
                                  <div className="min-w-0">
                                    <div className="font-medium truncate">{meta!.fileName}</div>
                                    <div className="text-[11px] opacity-75 font-mono tabular-nums">
                                      {meta!.badge} · {Math.ceil(meta!.sizeBytes / 1024)} KB
                                    </div>
                                  </div>
                                </div>
                                <div className="flex items-center gap-1.5 shrink-0">
                                  <button
                                    type="button"
                                    onClick={() => onPreviewFile(meta!)}
                                    className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg font-medium whitespace-nowrap transition-colors ${
                                      isUser
                                        ? 'bg-white/15 hover:bg-white/25 text-white'
                                        : 'bg-white dark:bg-[#0E1729] border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800'
                                    }`}
                                  >
                                    <Eye className="w-3 h-3" />
                                    Preview
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => void handleDownloadDirect(meta!.downloadUrl, meta!.fileName)}
                                    className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg font-semibold whitespace-nowrap transition-colors ${
                                      isUser
                                        ? 'bg-white text-blue-700 hover:bg-blue-50'
                                        : 'bg-blue-600 text-white hover:bg-blue-700'
                                    }`}
                                  >
                                    <Download className="w-3 h-3" />
                                    Download
                                  </button>
                                </div>
                              </div>
                            ))}
                          </div>
                        )}

                        {/* Interactive Human Approval Card */}
                        {approval && (
                          <ApprovalCard
                            approval={approval}
                            busy={running}
                            onDecide={(apr, dec, note) => void handleApprovalDecision(apr, dec, note)}
                            onPreviewScreenshot={(url, title) =>
                              onPreviewFile({ fileName: title, mimeType: 'image/png', downloadUrl: url })
                            }
                          />
                        )}
                      </div>
                    </div>
                  );
                })}

                {running && (
                  <div className="rounded-2xl bg-white dark:bg-[#0E1729] border border-blue-200/90 dark:border-blue-900/70 p-4 space-y-3 shadow-xs">
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex items-center gap-2 text-xs font-semibold text-slate-900 dark:text-white min-w-0">
                        <Loader2 className="w-4 h-4 text-blue-600 dark:text-blue-400 animate-spin shrink-0" />
                        <span>Live Execution in Progress</span>
                      </div>
                      <div className="flex items-center gap-2.5 shrink-0">
                        <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400 tabular-nums">
                          {elapsedSec}s
                        </span>
                        <button
                          type="button"
                          onClick={handleStopExecution}
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800/80 rounded-lg hover:bg-red-100 dark:hover:bg-red-950/70 transition-colors whitespace-nowrap"
                        >
                          <Square className="w-3 h-3 fill-current" />
                          Stop
                        </button>
                      </div>
                    </div>

                    {livePlanSteps.length > 0 && (
                      <div className="pt-2.5 border-t border-slate-100 dark:border-slate-800 space-y-1">
                        <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">Planned Steps</div>
                        <ol className="space-y-1">
                          {livePlanSteps.map((step, i) => (
                            <li key={`${step}_${i}`} className="text-xs text-slate-700 dark:text-slate-300 flex items-start gap-1.5">
                              <span className="font-mono text-[11px] text-slate-400">{i + 1}.</span>
                              <span>{step}</span>
                            </li>
                          ))}
                        </ol>
                      </div>
                    )}

                    <div className="pt-2.5 border-t border-slate-100 dark:border-slate-800 space-y-1.5 max-h-48 overflow-y-auto">
                      {liveEvents.length === 0 ? (
                        <p className="text-xs text-slate-500 dark:text-slate-400">
                          Connecting to Live Browser and dispatching first command...
                        </p>
                      ) : (
                        liveEvents.map((ev, idx) => (
                          <div key={`${ev.timestamp}_${idx}`} className="flex items-start justify-between gap-2 text-xs">
                            <div className="min-w-0">
                              {ev.toolName && (
                                <span className="font-mono text-[11px] text-blue-600 dark:text-blue-400 mr-1.5">
                                  {ev.toolName}
                                </span>
                              )}
                              <span
                                className={
                                  ev.status === 'failed'
                                    ? 'text-red-600 dark:text-red-400'
                                    : ev.status === 'paused'
                                      ? 'text-amber-700 dark:text-amber-400'
                                      : 'text-slate-700 dark:text-slate-300'
                                }
                              >
                                {ev.summary || ev.stage || ev.workflowTitle}
                              </span>
                            </div>
                            <span className="font-mono text-[10px] text-slate-400 tabular-nums shrink-0">
                              {new Date(ev.timestamp).toLocaleTimeString([], {
                                hour: '2-digit',
                                minute: '2-digit',
                                second: '2-digit',
                              })}
                            </span>
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                )}

                {!running && lastRunError && (
                  <div
                    role="alert"
                    className="rounded-2xl bg-red-50/90 dark:bg-red-950/30 border border-red-200 dark:border-red-900/70 p-4 space-y-3 shadow-xs"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-start gap-2.5 min-w-0">
                        <AlertTriangle className="w-4 h-4 text-red-600 dark:text-red-400 mt-0.5 shrink-0" />
                        <div className="space-y-1 min-w-0">
                          <div className="text-xs font-semibold text-red-900 dark:text-red-200">
                            Automation Interrupted
                          </div>
                          <p className="text-xs text-red-800 dark:text-red-300 leading-relaxed break-words">
                            {lastRunError.message}
                          </p>
                          <p className="text-[11px] text-red-700/80 dark:text-red-300/80 leading-relaxed">
                            {lastRunError.isQuotaError
                              ? 'Tip: Attach a billing-enabled Gemini API key in Settings > Secrets for higher daily quota, or click Retry to try again.'
                              : 'Tip: You can click Retry below, or use Manual Takeover in the Live Browser panel to complete any CAPTCHA or login step.'}
                          </p>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => setLastRunError(null)}
                        aria-label="Dismiss error"
                        className="p-1 rounded-lg text-red-600/80 hover:text-red-900 dark:text-red-400 dark:hover:text-red-200 hover:bg-red-100 dark:hover:bg-red-900/40 transition-colors shrink-0"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    <div className="flex items-center gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => {
                          const { instruction, targetUrl } = lastRunError;
                          void handleSendInstruction(instruction, targetUrl);
                        }}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-red-600 hover:bg-red-700 rounded-lg transition-colors whitespace-nowrap"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        Retry Instruction
                      </button>
                      <button
                        type="button"
                        onClick={() => setLastRunError(null)}
                        className="px-3 py-1.5 text-xs font-medium text-red-800 dark:text-red-200 bg-white dark:bg-red-950/60 border border-red-200 dark:border-red-800/80 hover:bg-red-50 rounded-lg transition-colors whitespace-nowrap"
                      >
                        Dismiss
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Attached Student Documents Bar (with one-click Passport Resize & OCR Review) */}
          {studentDocs.length > 0 && (
            <div className="px-4 py-2 bg-white/95 dark:bg-[#0E1729]/95 border-t border-slate-200/80 dark:border-slate-800/80 flex items-center gap-2 overflow-x-auto">
              <span className="text-xs text-slate-500 dark:text-slate-400 shrink-0">Active Documents:</span>
              {studentDocs.slice(0, 6).map((docItem) => {
                const ocr = extractedInfos.find((e) => e.documentId === docItem.id);
                return (
                  <div
                    key={docItem.id}
                    className="flex items-center gap-2 px-2.5 py-1 rounded-lg bg-slate-50 dark:bg-[#091122] border border-slate-200/80 dark:border-slate-700/80 text-xs shrink-0"
                  >
                    <button
                      type="button"
                      onClick={() => onPreviewFile(docItem)}
                      className="font-medium text-slate-800 dark:text-slate-100 hover:text-blue-600 max-w-[140px] truncate"
                    >
                      {docItem.fileName}
                    </button>
                    <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400 tabular-nums">
                      {docItem.width && docItem.height ? `${docItem.width}x${docItem.height} · ` : ''}
                      {Math.ceil(docItem.sizeBytes / 1024)}KB
                    </span>
                    {ocr && (
                      <span className="inline-flex items-center gap-0.5 text-[11px] text-emerald-700 dark:text-emerald-400">
                        <ScanText className="w-3 h-3" />
                        OCR
                      </span>
                    )}
                    {docItem.mimeType.startsWith('image/') && docItem.variant === 'original' && (
                      <button
                        type="button"
                        disabled={uploading}
                        onClick={() => void handlePrepareImage(docItem)}
                        title="Resize & compress to 300x300px <= 50KB while keeping original"
                        className="inline-flex items-center gap-1 text-[11px] text-blue-600 dark:text-blue-400 hover:underline whitespace-nowrap"
                      >
                        <SlidersHorizontal className="w-3 h-3" />
                        Prepare 300px
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {/* Elevated Command Centre Composer Dock */}
          <div className="p-3.5 sm:p-4 bg-white dark:bg-[#0E1729] border-t border-slate-200/80 dark:border-slate-800/80 space-y-2.5">
            {/* Dedicated Live Website URL Bar */}
            <div className="flex items-center gap-2">
              <div className="relative flex-1">
                <Globe className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={targetUrlInput}
                  onChange={(e) => setTargetUrlInput(e.target.value)}
                  placeholder="Enter live university portal URL (e.g. https://portal.university.edu)"
                  className="w-full pl-8 pr-3 py-2 text-xs font-mono bg-slate-50 dark:bg-[#091122] border border-slate-200 dark:border-slate-700/90 rounded-xl text-slate-800 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600/30 focus:border-blue-600 transition-colors"
                />
              </div>
              {portalBookmarks.length > 0 && (
                <select
                  aria-label="Saved University Portal Bookmarks"
                  value=""
                  onChange={(e) => {
                    if (e.target.value) setTargetUrlInput(e.target.value);
                  }}
                  className="px-2.5 py-2 text-xs bg-slate-50 dark:bg-[#091122] border border-slate-200 dark:border-slate-700/90 rounded-xl text-slate-700 dark:text-slate-200 max-w-[165px]"
                >
                  <option value="">Saved Portals</option>
                  {portalBookmarks.map((b) => (
                    <option key={b.id} value={b.endpointUrl}>
                      {b.name}
                    </option>
                  ))}
                </select>
              )}
              {activeStudent?.universityUrl && activeStudent.universityUrl !== targetUrlInput && (
                <button
                  type="button"
                  onClick={() => setTargetUrlInput(activeStudent.universityUrl || '')}
                  className="px-3 py-2 text-xs font-medium text-blue-700 dark:text-blue-400 bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-800 rounded-xl hover:bg-blue-100 transition-colors whitespace-nowrap shrink-0"
                >
                  Use Student URL
                </button>
              )}
            </div>

            {/* Chat Textarea + Upload + Voice + Send */}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void handleSendInstruction();
              }}
              className="flex items-end gap-2"
            >
              <input
                ref={fileInputRef}
                type="file"
                multiple
                accept=".jpg,.jpeg,.png,.webp,.pdf,.docx"
                className="hidden"
                onChange={(e) => {
                  if (e.target.files?.length) {
                    void handleFilesSelected(e.target.files);
                    e.target.value = '';
                  }
                }}
              />

              <button
                type="button"
                disabled={uploading}
                onClick={() => fileInputRef.current?.click()}
                title="Upload passport photo, O'Level result, or PDF"
                className="p-2.5 rounded-xl border border-slate-200 dark:border-slate-700/90 bg-slate-50 dark:bg-[#091122] text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors shrink-0 disabled:opacity-50"
              >
                {uploading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Paperclip className="w-4 h-4" />}
              </button>

              <button
                type="button"
                onClick={handleToggleVoice}
                title={listening ? 'Stop voice input' : 'Voice instruction'}
                className={`p-2.5 rounded-xl border transition-colors shrink-0 ${
                  listening
                    ? 'border-red-500 bg-red-50 dark:bg-red-950/40 text-red-600 dark:text-red-400'
                    : 'border-slate-200 dark:border-slate-700/90 bg-slate-50 dark:bg-[#091122] text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                {listening ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
              </button>

              <textarea
                rows={2}
                value={promptInput}
                onChange={(e) => setPromptInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    void handleSendInstruction();
                  }
                }}
                placeholder="Instruct FLOW naturally with student details, portal actions, or say 'Continue John's application'..."
                className="flex-1 resize-none px-3.5 py-2.5 text-sm bg-slate-50 dark:bg-[#091122] border border-slate-200 dark:border-slate-700/90 rounded-xl text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600/30 focus:border-blue-600 transition-colors"
              />

              {running ? (
                <button
                  type="button"
                  onClick={handleStopExecution}
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 text-sm font-semibold text-white bg-red-600 hover:bg-red-700 rounded-xl shadow-xs transition-colors whitespace-nowrap shrink-0"
                >
                  <Square className="w-3.5 h-3.5 fill-current" />
                  Stop
                </button>
              ) : (
                <button
                  type="submit"
                  disabled={!promptInput.trim()}
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 text-sm font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-xl shadow-xs transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
                >
                  <Send className="w-4 h-4" />
                  Run
                </button>
              )}
            </form>
          </div>
        </div>

        {/* Right / Expandable Live Playwright Browser Panel */}
        <div
          className={`${
            browserExpanded
              ? 'flex-1 w-full'
              : mobilePane === 'browser'
                ? 'flex-1 w-full lg:w-[46%] lg:max-w-[640px]'
                : 'hidden lg:block lg:w-[46%] lg:max-w-[640px]'
          } h-full min-h-0 shrink-0`}
        >
          <LiveBrowserPanel
            sessionId={activeSessionId}
            activeWorkflow={activeWorkflow}
            onUrlChange={setActiveBrowserUrl}
            onSessionStarted={(sid, url, title) => {
              onSessionChange(sid);
              setActiveBrowserUrl(url);
              void upsertBrowserSessionRecord(
                uid,
                sid,
                {
                  workflowId: activeWorkflowId || undefined,
                  studentId: activeStudentId || undefined,
                  currentUrl: url,
                  pageTitle: title,
                  status: 'active',
                },
                true
              );
            }}
            onSessionStopped={() => {
              if (activeSessionId) {
                void upsertBrowserSessionRecord(uid, activeSessionId, { status: 'closed' });
              }
              setActiveBrowserUrl('');
              onSessionChange(null);
            }}
            onDownloadDetected={async (dl) => {
              await saveGeneratedFile(uid, {
                studentId: activeStudentId || undefined,
                workflowId: activeWorkflowId || undefined,
                fileName: dl.fileName,
                storedName: dl.storedName,
                mimeType: dl.mimeType,
                sizeBytes: dl.sizeBytes,
                sourceUrl: dl.sourceUrl,
                category: dl.fileName.toLowerCase().includes('invoice') ? 'invoice' : 'other',
                downloadUrl: dl.downloadUrl,
              });
              await onRefreshData();
              onNotify(`Downloaded ${dl.fileName} and saved to Documents.`, 'success');
            }}
            onNotify={onNotify}
            allowedDomains={userProfile?.allowedDomains}
            cdpIntegrations={cdpIntegrations}
            selectedCdpUrl={selectedCdpUrl}
            onSelectCdpUrl={onSelectCdpUrl}
            expanded={browserExpanded}
            onToggleExpand={() => setBrowserExpanded((v) => !v)}
          />
        </div>
      </div>
    </div>
  );
}
