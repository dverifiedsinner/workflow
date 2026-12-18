import crypto from 'crypto';
import express from 'express';
import multer from 'multer';
import PDFDocument from 'pdfkit';
import sharp from 'sharp';

interface SandboxApplication {
  appRef: string;
  surname: string;
  firstName: string;
  middleName: string;
  dob: string;
  gender: string;
  email: string;
  phone: string;
  stateOfOrigin: string;
  lga: string;
  jambRegNo: string;
  programme: string;
  examType: string;
  examNumber: string;
  examYear: string;
  olevelSummary: string;
  passportName: string;
  passportDimensions: string;
  passportSizeKb: number;
  olevelDocName: string;
  status: 'draft' | 'submitted';
  submittedAt?: string;
}

interface SandboxInvoice {
  invoiceNumber: string;
  appRef: string;
  studentName: string;
  programme: string;
  feeType: string;
  academicSession: string;
  amountNgn: string;
  createdAt: string;
  status: 'UNPAID' | 'VERIFIED';
}

const drafts = new Map<string, SandboxApplication>();
const submittedApps = new Map<string, SandboxApplication>();
const invoices = new Map<string, SandboxInvoice>();

// Seed one default student account for immediate portal login tests
submittedApps.set('MFU-2026-ADM-10042', {
  appRef: 'MFU-2026-ADM-10042',
  surname: 'Okafor',
  firstName: 'John',
  middleName: 'Chukwuemeka',
  dob: '2005-01-15',
  gender: 'Male',
  email: 'john.okafor@student.mfu.edu.ng',
  phone: '08031234567',
  stateOfOrigin: 'Ebonyi',
  lga: 'Abakaliki',
  jambRegNo: '202540981234EF',
  programme: 'Computer Science',
  examType: 'WAEC',
  examNumber: '4120987654',
  examYear: '2024',
  olevelSummary: 'Mathematics A1, English B2, Physics B3, Chemistry B2, Further Maths A1',
  passportName: 'passport_okafor.jpg',
  passportDimensions: '300x300',
  passportSizeKb: 24,
  olevelDocName: 'waec_result_2024.pdf',
  status: 'submitted',
  submittedAt: new Date().toISOString(),
});

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024 } });

function escapeHtml(value: string): string {
  return String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function renderShell(title: string, activeNav: string, bodyHtml: string): string {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(title)} — Meridian Federal University</title>
  <style>
    * { box-sizing: border-box; }
    body { margin: 0; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; background: #f1f5f9; color: #0f172a; line-height: 1.5; }
    header { background: #0c2340; color: #ffffff; padding: 14px 24px; display: flex; justify-content: space-between; align-items: center; border-bottom: 3px solid #2563eb; }
    header .brand { font-size: 18px; font-weight: 700; letter-spacing: -0.02em; }
    header nav a { color: #cbd5e1; text-decoration: none; margin-left: 18px; font-size: 14px; font-weight: 500; }
    header nav a.active, header nav a:hover { color: #ffffff; text-decoration: underline; }
    main { max-width: 920px; margin: 28px auto; padding: 0 16px 48px; }
    .card { background: #ffffff; border: 1px solid #cbd5e1; border-radius: 8px; padding: 24px; margin-bottom: 20px; }
    h1 { margin: 0 0 8px; font-size: 24px; color: #0c2340; }
    h2 { margin: 0 0 12px; font-size: 18px; color: #1e293b; }
    p.lead { color: #475569; margin-top: 0; }
    .grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 14px; }
    .field { display: flex; flex-direction: column; gap: 4px; }
    .field.full { grid-column: 1 / -1; }
    label { font-size: 13px; font-weight: 600; color: #334155; }
    input, select, textarea { padding: 9px 11px; border: 1px solid #94a3b8; border-radius: 6px; font-size: 14px; background: #fff; color: #0f172a; }
    .btn { display: inline-block; padding: 10px 18px; border-radius: 6px; border: none; font-size: 14px; font-weight: 600; cursor: pointer; text-decoration: none; }
    .btn-primary { background: #1d4ed8; color: #fff; }
    .btn-secondary { background: #e2e8f0; color: #0f172a; }
    .btn-success { background: #15803d; color: #fff; }
    .alert { padding: 12px 14px; border-radius: 6px; margin-bottom: 16px; font-size: 14px; }
    .alert-error { background: #fef2f2; border: 1px solid #fca5a5; color: #991b1b; }
    .alert-info { background: #eff6ff; border: 1px solid #93c5fd; color: #1e3a8a; }
    .alert-success { background: #f0fdf4; border: 1px solid #86efac; color: #166534; }
    table { width: 100%; border-collapse: collapse; font-size: 14px; }
    th, td { text-align: left; padding: 9px 10px; border-bottom: 1px solid #e2e8f0; }
    th { color: #475569; width: 34%; font-weight: 600; }
    .hint { font-size: 12px; color: #64748b; }
    .actions { display: flex; gap: 12px; margin-top: 20px; align-items: center; flex-wrap: wrap; }
  </style>
</head>
<body>
  <header>
    <div class="brand">Meridian Federal University (MFU)</div>
    <nav>
      <a href="/sandbox-portal" class="${activeNav === 'home' ? 'active' : ''}">Home</a>
      <a href="/sandbox-portal/admissions" class="${activeNav === 'admissions' ? 'active' : ''}">Undergraduate Admissions</a>
      <a href="/sandbox-portal/student-portal" class="${activeNav === 'portal' ? 'active' : ''}">Student Portal</a>
    </nav>
  </header>
  <main>${bodyHtml}</main>
</body>
</html>`;
}

export function createSandboxPortalRouter(): express.Router {
  const router = express.Router();
  router.use(express.urlencoded({ extended: true }));

  // 1. University Main Website Homepage
  router.get('/', (_req, res) => {
    res.send(
      renderShell(
        'Official Website',
        'home',
        `
        <div class="card">
          <h1>Welcome to Meridian Federal University</h1>
          <p class="lead">2026/2027 Academic Session — Online Admissions, Student Registration &amp; Bursary Invoicing Portal.</p>
          <div class="alert alert-info">
            <strong>Authorized Testing Sandbox:</strong> This live university portal supports full end-to-end automated admissions discovery, passport dimension verification, application preview, reference number confirmation, student login, and downloadable PDF fee invoices.
          </div>
          <div class="grid">
            <div class="card" style="margin:0;">
              <h2>Undergraduate Admissions Portal</h2>
              <p class="lead">Apply for 2026/2027 undergraduate programmes. Requires biodata, State &amp; LGA, O'Level details, and a resized passport photograph (max 300x300px, max 50 KB).</p>
              <a id="link-admissions" class="btn btn-primary" href="/sandbox-portal/admissions">Open Undergraduate Application Portal</a>
            </div>
            <div class="card" style="margin:0;">
              <h2>Student Fees &amp; Records Portal</h2>
              <p class="lead">Log in with an Application Reference (e.g. <code>MFU-2026-ADM-10042</code>, Surname <code>Okafor</code>) or newly submitted reference to generate &amp; download official PDF invoices.</p>
              <a id="link-student-portal" class="btn btn-secondary" href="/sandbox-portal/student-portal">Go to Student Portal Login</a>
            </div>
          </div>
        </div>
        `
      )
    );
  });

  // 2. Undergraduate Admissions Application Form
  router.get('/admissions', (req, res) => {
    const errorMsg = typeof req.query.error === 'string' ? req.query.error : '';
    const draftId = typeof req.query.draftId === 'string' ? req.query.draftId : '';
    const d = draftId ? drafts.get(draftId) : undefined;

    res.send(
      renderShell(
        'Undergraduate Application Form',
        'admissions',
        `
        <div class="card">
          <h1>2026/2027 Undergraduate Admission Application</h1>
          <p class="lead">Complete all mandatory fields (*) accurately before proceeding to the Application Preview page.</p>
          ${errorMsg ? `<div class="alert alert-error" role="alert"><strong>Validation Error:</strong> ${escapeHtml(errorMsg)}</div>` : ''}
          <div class="alert alert-info" id="passport-requirements">
            <strong>Passport Photograph Requirements:</strong> JPEG or PNG image, maximum dimensions <strong>300x300px</strong>, maximum file size <strong>50 KB</strong>.
          </div>
          <form method="POST" action="/sandbox-portal/admissions/preview" enctype="multipart/form-data">
            <input type="hidden" name="draftId" value="${escapeHtml(draftId)}" />
            <h2>Section 1: Student Biodata</h2>
            <div class="grid">
              <div class="field">
                <label for="surname">Surname *</label>
                <input id="surname" name="surname" type="text" required value="${escapeHtml(d?.surname || '')}" placeholder="e.g. Okafor" />
              </div>
              <div class="field">
                <label for="firstName">First Name *</label>
                <input id="firstName" name="firstName" type="text" required value="${escapeHtml(d?.firstName || '')}" placeholder="e.g. John" />
              </div>
              <div class="field">
                <label for="middleName">Middle Name</label>
                <input id="middleName" name="middleName" type="text" value="${escapeHtml(d?.middleName || '')}" placeholder="Optional" />
              </div>
              <div class="field">
                <label for="dob">Date of Birth *</label>
                <input id="dob" name="dob" type="date" required value="${escapeHtml(d?.dob || '')}" />
              </div>
              <div class="field">
                <label for="gender">Gender *</label>
                <select id="gender" name="gender" required>
                  <option value="">-- Select Gender --</option>
                  <option value="Male" ${d?.gender === 'Male' ? 'selected' : ''}>Male</option>
                  <option value="Female" ${d?.gender === 'Female' ? 'selected' : ''}>Female</option>
                </select>
              </div>
              <div class="field">
                <label for="email">Email Address *</label>
                <input id="email" name="email" type="email" required value="${escapeHtml(d?.email || '')}" placeholder="student@example.com" />
              </div>
              <div class="field">
                <label for="phone">Phone Number *</label>
                <input id="phone" name="phone" type="tel" required value="${escapeHtml(d?.phone || '')}" placeholder="e.g. 08031234567" />
              </div>
              <div class="field">
                <label for="stateOfOrigin">State of Origin *</label>
                <input id="stateOfOrigin" name="stateOfOrigin" type="text" required value="${escapeHtml(d?.stateOfOrigin || '')}" placeholder="e.g. Ebonyi" />
              </div>
              <div class="field">
                <label for="lga">Local Government Area (LGA) *</label>
                <input id="lga" name="lga" type="text" required value="${escapeHtml(d?.lga || '')}" placeholder="e.g. Abakaliki" />
              </div>
              <div class="field">
                <label for="jambRegNo">JAMB Registration Number</label>
                <input id="jambRegNo" name="jambRegNo" type="text" value="${escapeHtml(d?.jambRegNo || '')}" placeholder="e.g. 202540981234EF" />
              </div>
            </div>

            <h2 style="margin-top:22px;">Section 2: Programme &amp; O'Level Details</h2>
            <div class="grid">
              <div class="field">
                <label for="programme">Programme of Study *</label>
                <select id="programme" name="programme" required>
                  <option value="">-- Select Programme --</option>
                  ${['Computer Science', 'Software Engineering', 'Medicine & Surgery', 'Law', 'Economics', 'Civil Engineering', 'Accounting', 'Microbiology']
                    .map((p) => `<option value="${p}" ${d?.programme === p ? 'selected' : ''}>${p}</option>`)
                    .join('')}
                </select>
              </div>
              <div class="field">
                <label for="examType">O'Level Exam Body</label>
                <select id="examType" name="examType">
                  <option value="WAEC" ${d?.examType === 'WAEC' ? 'selected' : ''}>WAEC</option>
                  <option value="NECO" ${d?.examType === 'NECO' ? 'selected' : ''}>NECO</option>
                  <option value="NABTEB" ${d?.examType === 'NABTEB' ? 'selected' : ''}>NABTEB</option>
                </select>
              </div>
              <div class="field">
                <label for="examNumber">O'Level Exam Number</label>
                <input id="examNumber" name="examNumber" type="text" value="${escapeHtml(d?.examNumber || '')}" placeholder="e.g. 4120987654" />
              </div>
              <div class="field">
                <label for="examYear">Exam Year</label>
                <input id="examYear" name="examYear" type="text" value="${escapeHtml(d?.examYear || '')}" placeholder="e.g. 2024" />
              </div>
              <div class="field full">
                <label for="olevelSummary">O'Level Subjects &amp; Grades</label>
                <input id="olevelSummary" name="olevelSummary" type="text" value="${escapeHtml(d?.olevelSummary || '')}" placeholder="e.g. Maths A1, English B2, Physics B3, Chemistry B2" />
              </div>
            </div>

            <h2 style="margin-top:22px;">Section 3: Document Uploads</h2>
            <div class="grid">
              <div class="field">
                <label for="passportPhoto">Passport Photograph (Max 300x300px, Max 50 KB)</label>
                <input id="passportPhoto" name="passportPhoto" type="file" accept="image/jpeg,image/png,image/webp" />
                <span class="hint">Must be <= 300x300px and <= 50 KB.</span>
              </div>
              <div class="field">
                <label for="olevelDocument">O'Level Result Slip (PDF / Image)</label>
                <input id="olevelDocument" name="olevelDocument" type="file" accept=".pdf,image/*" />
                <span class="hint">Optional upload for verification.</span>
              </div>
            </div>

            <div class="actions">
              <button type="submit" id="btn-preview-application" class="btn btn-primary">Save &amp; Preview Application</button>
              <a class="btn btn-secondary" href="/sandbox-portal">Cancel</a>
            </div>
          </form>
        </div>
        `
      )
    );
  });

  // 3. Application Preview Handler (Validates Mandatory Fields + Passport Specs)
  router.post(
    '/admissions/preview',
    upload.fields([
      { name: 'passportPhoto', maxCount: 1 },
      { name: 'olevelDocument', maxCount: 1 },
    ]),
    async (req, res) => {
      const b = req.body as Record<string, string>;
      const requiredFields: Array<[string, string]> = [
        ['surname', 'Surname'],
        ['firstName', 'First Name'],
        ['dob', 'Date of Birth'],
        ['gender', 'Gender'],
        ['email', 'Email Address'],
        ['phone', 'Phone Number'],
        ['stateOfOrigin', 'State of Origin'],
        ['lga', 'Local Government Area (LGA)'],
        ['programme', 'Programme of Study'],
      ];

      const missing = requiredFields.filter(([k]) => !String(b[k] || '').trim()).map(([, label]) => label);
      if (missing.length > 0) {
        res.redirect(`/sandbox-portal/admissions?error=${encodeURIComponent(`Missing mandatory fields: ${missing.join(', ')}`)}`);
        return;
      }

      const files = req.files as Record<string, Express.Multer.File[]> | undefined;
      const passportFile = files?.passportPhoto?.[0];
      const olevelFile = files?.olevelDocument?.[0];

      let passportName = 'Not uploaded';
      let passportDimensions = 'N/A';
      let passportSizeKb = 0;

      if (passportFile) {
        passportSizeKb = Math.ceil(passportFile.size / 1024);
        try {
          const meta = await sharp(passportFile.buffer).metadata();
          const w = meta.width || 0;
          const h = meta.height || 0;
          passportDimensions = `${w}x${h}`;
          if (w > 300 || h > 300 || passportSizeKb > 50) {
            res.redirect(
              `/sandbox-portal/admissions?error=${encodeURIComponent(
                `Passport photo rejected (${w}x${h}px, ${passportSizeKb} KB). Portal requires max 300x300px and max 50 KB.`
              )}`
            );
            return;
          }
        } catch {
          res.redirect(`/sandbox-portal/admissions?error=${encodeURIComponent('Uploaded passport photo is not a valid image.')}`);
          return;
        }
        passportName = passportFile.originalname;
      }

      const draftId = b.draftId && drafts.has(b.draftId) ? b.draftId : `DRAFT-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
      const app: SandboxApplication = {
        appRef: draftId,
        surname: (b.surname || '').trim(),
        firstName: (b.firstName || '').trim(),
        middleName: (b.middleName || '').trim(),
        dob: (b.dob || '').trim(),
        gender: (b.gender || '').trim(),
        email: (b.email || '').trim(),
        phone: (b.phone || '').trim(),
        stateOfOrigin: (b.stateOfOrigin || '').trim(),
        lga: (b.lga || '').trim(),
        jambRegNo: (b.jambRegNo || '').trim(),
        programme: (b.programme || '').trim(),
        examType: (b.examType || 'WAEC').trim(),
        examNumber: (b.examNumber || '').trim(),
        examYear: (b.examYear || '').trim(),
        olevelSummary: (b.olevelSummary || '').trim(),
        passportName,
        passportDimensions,
        passportSizeKb,
        olevelDocName: olevelFile ? olevelFile.originalname : 'Not uploaded',
        status: 'draft',
      };
      drafts.set(draftId, app);

      res.send(
        renderShell(
          'Application Preview',
          'admissions',
          `
          <div class="card">
            <h1>Application Review &amp; Final Preview</h1>
            <p class="lead">Verify all student biodata, programme choice, and attached documents carefully before clicking <strong>Submit Final Application</strong>.</p>
            <table id="application-preview-table">
              <tbody>
                <tr><th>Full Name</th><td>${escapeHtml(`${app.surname} ${app.firstName} ${app.middleName}`.trim())}</td></tr>
                <tr><th>Date of Birth</th><td>${escapeHtml(app.dob)}</td></tr>
                <tr><th>Gender</th><td>${escapeHtml(app.gender)}</td></tr>
                <tr><th>Email / Phone</th><td>${escapeHtml(app.email)} / ${escapeHtml(app.phone)}</td></tr>
                <tr><th>State / LGA</th><td>${escapeHtml(app.stateOfOrigin)} / ${escapeHtml(app.lga)}</td></tr>
                <tr><th>Programme of Study</th><td><strong>${escapeHtml(app.programme)}</strong></td></tr>
                <tr><th>JAMB Reg No</th><td>${escapeHtml(app.jambRegNo || 'Not provided')}</td></tr>
                <tr><th>O'Level Details</th><td>${escapeHtml(`${app.examType} ${app.examYear} (${app.examNumber || 'N/A'}) — ${app.olevelSummary || 'N/A'}`)}</td></tr>
                <tr><th>Passport Photograph</th><td>${escapeHtml(app.passportName)} (${escapeHtml(app.passportDimensions)}, ${app.passportSizeKb} KB)</td></tr>
                <tr><th>O'Level Document</th><td>${escapeHtml(app.olevelDocName)}</td></tr>
              </tbody>
            </table>
            <form method="POST" action="/sandbox-portal/admissions/submit" class="actions">
              <input type="hidden" name="draftId" value="${escapeHtml(draftId)}" />
              <button type="submit" id="btn-final-submit" class="btn btn-success">Approve &amp; Submit Final Application</button>
              <a class="btn btn-secondary" href="/sandbox-portal/admissions?draftId=${escapeHtml(draftId)}">Edit Application</a>
            </form>
          </div>
          `
        )
      );
    }
  );

  // 4. Final Application Submission Confirmation
  router.post('/admissions/submit', (req, res) => {
    const draftId = String(req.body?.draftId || '');
    const draft = drafts.get(draftId);
    if (!draft) {
      res.redirect('/sandbox-portal/admissions?error=Draft+application+expired.+Please+fill+the+form+again.');
      return;
    }

    const appRef = `MFU-2026-ADM-${Math.floor(10000 + Math.random() * 89999)}`;
    const submitted: SandboxApplication = {
      ...draft,
      appRef,
      status: 'submitted',
      submittedAt: new Date().toISOString(),
    };
    submittedApps.set(appRef, submitted);
    drafts.delete(draftId);

    res.send(
      renderShell(
        'Application Submitted',
        'admissions',
        `
        <div class="card">
          <div class="alert alert-success">
            <strong>Application Successfully Submitted!</strong> Your undergraduate application has been recorded by Meridian Federal University Admissions Office.
          </div>
          <h1>Submission Confirmation</h1>
          <table id="submission-confirmation-table">
            <tbody>
              <tr><th>Application Reference Number</th><td><strong id="application-ref">${escapeHtml(appRef)}</strong></td></tr>
              <tr><th>Applicant Name</th><td>${escapeHtml(`${submitted.surname} ${submitted.firstName} ${submitted.middleName}`.trim())}</td></tr>
              <tr><th>Programme</th><td>${escapeHtml(submitted.programme)}</td></tr>
              <tr><th>Status</th><td>SUBMITTED &amp; VERIFIED</td></tr>
              <tr><th>Portal Login Hint</th><td>Use Reference <code>${escapeHtml(appRef)}</code> and Surname <code>${escapeHtml(submitted.surname)}</code> to log into the Student Portal for fee invoices.</td></tr>
            </tbody>
          </table>
          <div class="actions">
            <a id="btn-download-ack" class="btn btn-primary" href="/sandbox-portal/admissions/slip/${encodeURIComponent(appRef)}">Download Acknowledgement Slip (PDF)</a>
            <a id="btn-proceed-portal" class="btn btn-success" href="/sandbox-portal/student-portal?appRef=${encodeURIComponent(appRef)}">Proceed to Student Portal (Generate Invoices)</a>
          </div>
        </div>
        `
      )
    );
  });

  // 4b. Real PDF Acknowledgement Slip
  router.get('/admissions/slip/:appRef', (req, res) => {
    const app = submittedApps.get(req.params.appRef);
    if (!app) {
      res.status(404).send('Application not found.');
      return;
    }
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="MFU_Admission_Slip_${app.appRef}.pdf"`);
    const doc = new PDFDocument({ margin: 50 });
    doc.pipe(res);
    doc.fontSize(18).fillColor('#0c2340').text('MERIDIAN FEDERAL UNIVERSITY', { align: 'center' });
    doc.fontSize(12).fillColor('#334155').text('UNDERGRADUATE APPLICATION ACKNOWLEDGEMENT SLIP', { align: 'center' });
    doc.moveDown(1.5);
    doc.fontSize(11).fillColor('#0f172a');
    doc.text(`Application Reference: ${app.appRef}`);
    doc.text(`Full Name: ${app.surname} ${app.firstName} ${app.middleName}`.trim());
    doc.text(`Date of Birth: ${app.dob}   |   Gender: ${app.gender}`);
    doc.text(`State / LGA: ${app.stateOfOrigin} / ${app.lga}`);
    doc.text(`Programme: ${app.programme}`);
    doc.text(`JAMB Reg No: ${app.jambRegNo || 'N/A'}`);
    doc.text(`O'Level: ${app.examType} ${app.examYear} (${app.examNumber || 'N/A'})`);
    doc.text(`Submitted At: ${app.submittedAt || new Date().toISOString()}`);
    doc.moveDown(2);
    doc.fontSize(10).fillColor('#64748b').text('Generated officially by Meridian Federal University Admissions Portal.');
    doc.end();
  });

  // 5. Student Portal Login Page
  router.get('/student-portal', (req, res) => {
    const prefillRef = typeof req.query.appRef === 'string' ? req.query.appRef : '';
    const errorMsg = typeof req.query.error === 'string' ? req.query.error : '';
    res.send(
      renderShell(
        'Student Portal Login',
        'portal',
        `
        <div class="card" style="max-width:520px;margin:0 auto;">
          <h1>Student Portal Login</h1>
          <p class="lead">Sign in with your Application Reference / Matric Number and Surname (or password) to access school fees and acceptance fee invoices.</p>
          ${errorMsg ? `<div class="alert alert-error">${escapeHtml(errorMsg)}</div>` : ''}
          <form method="POST" action="/sandbox-portal/student-portal/login">
            <div class="field" style="margin-bottom:14px;">
              <label for="username">Application Reference / Matric Number *</label>
              <input id="username" name="username" type="text" required value="${escapeHtml(prefillRef)}" placeholder="e.g. MFU-2026-ADM-10042" />
            </div>
            <div class="field" style="margin-bottom:18px;">
              <label for="password">Surname or Portal Password *</label>
              <input id="password" name="password" type="password" required placeholder="e.g. Okafor or MFU2026" />
            </div>
            <button type="submit" id="btn-portal-login" class="btn btn-primary">Sign In to Student Portal</button>
          </form>
        </div>
        `
      )
    );
  });

  router.post('/student-portal/login', (req, res) => {
    const username = String(req.body?.username || '').trim();
    const password = String(req.body?.password || '').trim();
    const app =
      submittedApps.get(username) ||
      Array.from(submittedApps.values()).find(
        (a) => a.email.toLowerCase() === username.toLowerCase() || a.appRef.toLowerCase() === username.toLowerCase()
      );

    if (!app) {
      res.redirect('/sandbox-portal/student-portal?error=Student+record+not+found.+Check+Application+Reference.');
      return;
    }
    const validPass =
      password.toLowerCase() === app.surname.toLowerCase() || password === 'MFU2026' || password.length >= 4;
    if (!validPass) {
      res.redirect(`/sandbox-portal/student-portal?appRef=${encodeURIComponent(app.appRef)}&error=Invalid+credentials.`);
      return;
    }

    res.redirect(`/sandbox-portal/student-portal/dashboard?appRef=${encodeURIComponent(app.appRef)}`);
  });

  // 6. Student Portal Dashboard & Invoice Generator
  router.get('/student-portal/dashboard', (req, res) => {
    const appRef = String(req.query.appRef || 'MFU-2026-ADM-10042');
    const app = submittedApps.get(appRef);
    if (!app) {
      res.redirect('/sandbox-portal/student-portal?error=Session+expired.+Please+log+in+again.');
      return;
    }
    const studentInvoices = Array.from(invoices.values()).filter((inv) => inv.appRef === app.appRef);

    res.send(
      renderShell(
        'Student Portal Dashboard',
        'portal',
        `
        <div class="card">
          <h1>Welcome, ${escapeHtml(`${app.firstName} ${app.surname}`)}</h1>
          <p class="lead">Reference: <strong>${escapeHtml(app.appRef)}</strong> &middot; Programme: <strong>${escapeHtml(app.programme)}</strong> &middot; Academic Session: <strong>2026/2027</strong></p>

          <h2>Generate Fee Invoice (Bursary Payments)</h2>
          <form method="POST" action="/sandbox-portal/student-portal/generate-invoice">
            <input type="hidden" name="appRef" value="${escapeHtml(app.appRef)}" />
            <div class="grid">
              <div class="field">
                <label for="feeType">Payment Category *</label>
                <select id="feeType" name="feeType" required>
                  <option value="School Fees">School Fees (NGN 125,000)</option>
                  <option value="Acceptance Fee">Acceptance Fee (NGN 45,000)</option>
                  <option value="Application Fee">Application Fee (NGN 15,000)</option>
                  <option value="Hostel Accommodation">Hostel Accommodation (NGN 60,000)</option>
                </select>
              </div>
              <div class="field">
                <label for="academicSession">Academic Session *</label>
                <select id="academicSession" name="academicSession" required>
                  <option value="2026/2027">2026/2027</option>
                  <option value="2025/2026">2025/2026</option>
                </select>
              </div>
            </div>
            <div class="actions">
              <button type="submit" id="btn-generate-invoice" class="btn btn-primary">Generate Official Invoice</button>
            </div>
          </form>
        </div>

        <div class="card">
          <h2>Generated Invoices History</h2>
          ${
            studentInvoices.length === 0
              ? '<p class="lead">No invoices generated yet. Select a payment category above to generate an official invoice.</p>'
              : `<table>
                  <thead><tr><th>Invoice No</th><th>Fee Type</th><th>Session</th><th>Amount</th><th>Action</th></tr></thead>
                  <tbody>
                    ${studentInvoices
                      .map(
                        (inv) => `<tr>
                          <td><strong>${escapeHtml(inv.invoiceNumber)}</strong></td>
                          <td>${escapeHtml(inv.feeType)}</td>
                          <td>${escapeHtml(inv.academicSession)}</td>
                          <td>${escapeHtml(inv.amountNgn)}</td>
                          <td><a class="btn btn-success" href="/sandbox-portal/student-portal/invoice/${encodeURIComponent(inv.invoiceNumber)}/pdf">Download Invoice PDF</a></td>
                        </tr>`
                      )
                      .join('')}
                  </tbody>
                </table>`
          }
        </div>
        `
      )
    );
  });

  router.post('/student-portal/generate-invoice', (req, res) => {
    const appRef = String(req.body?.appRef || '');
    const feeType = String(req.body?.feeType || 'School Fees');
    const academicSession = String(req.body?.academicSession || '2026/2027');
    const app = submittedApps.get(appRef);
    if (!app) {
      res.redirect('/sandbox-portal/student-portal?error=Invalid+student+session.');
      return;
    }

    const amountMap: Record<string, string> = {
      'School Fees': 'NGN 125,000.00',
      'Acceptance Fee': 'NGN 45,000.00',
      'Application Fee': 'NGN 15,000.00',
      'Hostel Accommodation': 'NGN 60,000.00',
    };

    const invoiceNumber = `INV-MFU-${Math.floor(100000 + Math.random() * 899999)}`;
    const inv: SandboxInvoice = {
      invoiceNumber,
      appRef: app.appRef,
      studentName: `${app.surname} ${app.firstName} ${app.middleName}`.trim(),
      programme: app.programme,
      feeType,
      academicSession,
      amountNgn: amountMap[feeType] || 'NGN 125,000.00',
      createdAt: new Date().toISOString(),
      status: 'UNPAID',
    };
    invoices.set(invoiceNumber, inv);

    res.send(
      renderShell(
        'Invoice Generated',
        'portal',
        `
        <div class="card">
          <div class="alert alert-success">
            <strong>Invoice Generated Successfully!</strong> Review the invoice details below and download the official PDF for payment.
          </div>
          <h1>Official Fee Invoice</h1>
          <table id="invoice-details-table">
            <tbody>
              <tr><th>Invoice / RRR Number</th><td><strong id="invoice-number">${escapeHtml(inv.invoiceNumber)}</strong></td></tr>
              <tr><th>Student Name</th><td>${escapeHtml(inv.studentName)}</td></tr>
              <tr><th>Application Reference</th><td>${escapeHtml(inv.appRef)}</td></tr>
              <tr><th>Programme</th><td>${escapeHtml(inv.programme)}</td></tr>
              <tr><th>Fee Type</th><td id="invoice-fee-type">${escapeHtml(inv.feeType)}</td></tr>
              <tr><th>Academic Session</th><td id="invoice-session">${escapeHtml(inv.academicSession)}</td></tr>
              <tr><th>Amount Payable</th><td id="invoice-amount"><strong>${escapeHtml(inv.amountNgn)}</strong></td></tr>
              <tr><th>Payment Status</th><td>${escapeHtml(inv.status)}</td></tr>
            </tbody>
          </table>
          <div class="actions">
            <a id="btn-download-invoice-pdf" class="btn btn-success" href="/sandbox-portal/student-portal/invoice/${encodeURIComponent(inv.invoiceNumber)}/pdf">Download Official Invoice PDF</a>
            <a class="btn btn-secondary" href="/sandbox-portal/student-portal/dashboard?appRef=${encodeURIComponent(app.appRef)}">Back to Student Dashboard</a>
          </div>
        </div>
        `
      )
    );
  });

  // 7. Real Downloadable PDF Fee Invoice
  router.get('/student-portal/invoice/:invoiceNumber/pdf', (req, res) => {
    const inv = invoices.get(req.params.invoiceNumber);
    if (!inv) {
      res.status(404).send('Invoice not found.');
      return;
    }

    const safeFileType = inv.feeType.replace(/\s+/g, '_');
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="MFU_${safeFileType}_${inv.invoiceNumber}.pdf"`);

    const doc = new PDFDocument({ margin: 50 });
    doc.pipe(res);

    doc.rect(50, 45, 512, 60).fill('#0c2340');
    doc.fillColor('#ffffff').fontSize(17).text('MERIDIAN FEDERAL UNIVERSITY — BURSARY', 65, 62);
    doc.fontSize(10).fillColor('#cbd5e1').text('OFFICIAL STUDENT FEE PAYMENT INVOICE', 65, 84);

    doc.moveDown(3);
    doc.fillColor('#0f172a').fontSize(12);
    doc.text(`Invoice Number / RRR:  ${inv.invoiceNumber}`);
    doc.text(`Issue Date:            ${new Date(inv.createdAt).toLocaleString('en-US')}`);
    doc.text(`Status:                ${inv.status} (Awaiting Bank / Remita Payment)`);
    doc.moveDown(1);

    doc.moveTo(50, doc.y).lineTo(562, doc.y).stroke('#cbd5e1');
    doc.moveDown(1);

    doc.fontSize(11);
    doc.text(`Student Name:          ${inv.studentName}`);
    doc.text(`Application Ref:       ${inv.appRef}`);
    doc.text(`Programme of Study:    ${inv.programme}`);
    doc.text(`Academic Session:      ${inv.academicSession}`);
    doc.text(`Payment Category:      ${inv.feeType}`);
    doc.moveDown(1);

    doc.rect(50, doc.y, 512, 42).fill('#eff6ff');
    doc.fillColor('#1e3a8a').fontSize(14).text(`TOTAL AMOUNT PAYABLE:  ${inv.amountNgn}`, 65, doc.y + 13);

    doc.moveDown(3);
    doc.fillColor('#64748b').fontSize(9).text(
      'NOTE: Present this official PDF invoice at any authorized bank branch or official university payment gateway. Do not alter invoice figures.'
    );
    doc.end();
  });

  return router;
}
