import React, { useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  ExternalLink,
  Eye,
  EyeOff,
  Loader2,
  Lock,
  Mail,
  Moon,
  Sun,
  User,
} from 'lucide-react';
import {
  formatAuthError,
  resetPassword,
  signInWithEmail,
  signInWithGoogle,
  signUpWithEmail,
  type FormattedAuthError,
} from '../lib/firebase';

interface AuthScreenProps {
  theme: 'light' | 'dark';
  onToggleTheme: (next: 'light' | 'dark') => void;
  initialError?: FormattedAuthError | null;
}

type AuthMode = 'signin' | 'signup' | 'reset';

function FlowBrandMark({ size = 28 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 28 28" fill="none" aria-hidden="true">
      <rect width="28" height="28" rx="8" fill="#2563EB" />
      <path d="M7.5 9.5H20.5M7.5 14H16.5M7.5 18.5H13" stroke="white" strokeWidth="2.3" strokeLinecap="round" />
      <circle cx="19.5" cy="18.5" r="2.1" fill="#BFDBFE" />
    </svg>
  );
}

function GoogleMark() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M23.745 12.27c0-.79-.07-1.54-.19-2.27h-11.3v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z"
      />
      <path
        fill="#34A853"
        d="M12.255 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96h-3.98v3.09C3.515 21.3 7.565 24 12.255 24z"
      />
      <path
        fill="#FBBC05"
        d="M5.525 14.29c-.25-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.62h-3.98a11.86 11.86 0 0 0 0 10.76l3.98-3.09z"
      />
      <path
        fill="#EA4335"
        d="M12.255 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C18.205 1.19 15.495 0 12.255 0c-4.69 0-8.74 2.7-10.71 6.62l3.98 3.09c.95-2.85 3.6-4.96 6.73-4.96z"
      />
    </svg>
  );
}

export function AuthScreen({ theme, onToggleTheme, initialError = null }: AuthScreenProps) {
  const [mode, setMode] = useState<AuthMode>('signin');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [googleBusy, setGoogleBusy] = useState(false);
  const [authError, setAuthError] = useState<FormattedAuthError | null>(initialError);
  const [resetSent, setResetSent] = useState(false);

  const switchMode = (next: AuthMode) => {
    setMode(next);
    setAuthError(null);
    setResetSent(false);
  };

  const handleEmailSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    setResetSent(false);

    const cleanEmail = email.trim();
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setAuthError({ code: 'validation', message: 'Enter a valid work or institutional email address.' });
      return;
    }

    if (mode === 'reset') {
      setSubmitting(true);
      try {
        await resetPassword(cleanEmail);
        setResetSent(true);
      } catch (err) {
        setAuthError(formatAuthError(err));
      } finally {
        setSubmitting(false);
      }
      return;
    }

    if (mode === 'signup') {
      if (!fullName.trim() || fullName.trim().length < 2) {
        setAuthError({ code: 'validation', message: 'Enter your full name to create your administrator profile.' });
        return;
      }
      if (password.length < 8) {
        setAuthError({ code: 'validation', message: 'Use at least 8 characters for your password.' });
        return;
      }
      if (password !== confirmPassword) {
        setAuthError({ code: 'validation', message: 'Passwords do not match. Please re-enter to confirm.' });
        return;
      }
    } else if (!password) {
      setAuthError({ code: 'validation', message: 'Enter your password to sign in.' });
      return;
    }

    setSubmitting(true);
    try {
      if (mode === 'signup') {
        await signUpWithEmail(fullName, cleanEmail, password);
      } else {
        await signInWithEmail(cleanEmail, password);
      }
    } catch (err) {
      setAuthError(formatAuthError(err));
    } finally {
      setSubmitting(false);
    }
  };

  const handleGoogleAuth = async () => {
    setAuthError(null);
    setGoogleBusy(true);
    try {
      await signInWithGoogle();
    } catch (err) {
      setAuthError(formatAuthError(err));
    } finally {
      setGoogleBusy(false);
    }
  };

  const passwordLongEnough = password.length >= 8;

  return (
    <div className="min-h-screen w-full flex flex-col lg:flex-row items-stretch bg-[#F8FAFC] dark:bg-[#070D19] text-slate-900 dark:text-slate-100">
      {/* Left Brand & Value Architecture Column */}
      <section className="lg:w-[48%] xl:w-[50%] auth-canvas-mesh text-white p-8 sm:p-12 lg:p-16 flex flex-col justify-between relative overflow-hidden">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <FlowBrandMark size={30} />
            <span className="text-xl font-bold tracking-tight text-white">FLOW</span>
          </div>
          <span className="text-xs text-slate-400 hidden sm:inline">University ICT &amp; Admissions</span>
        </div>

        <div className="max-w-lg my-12 lg:my-0 space-y-8">
          <div className="space-y-4">
            <h1 className="text-3xl sm:text-4xl lg:text-[2.6rem] font-bold tracking-tight leading-[1.12] text-white">
              Intelligent portal automation built for admissions teams
            </h1>
            <p className="text-sm sm:text-base text-slate-300/90 leading-relaxed">
              Coordinate live university portal registrations, extract O&apos;Level and JAMB data from uploaded documents, prepare compliant passport photos, and retrieve official PDF fee invoices from one unified command centre.
            </p>
          </div>

          <div className="divide-y divide-white/10 border-t border-b border-white/10">
            <div className="py-4 grid grid-cols-12 gap-3 items-baseline">
              <span className="col-span-2 font-mono text-xs text-blue-300">01</span>
              <div className="col-span-10 space-y-1">
                <div className="text-sm font-semibold text-white">Live Real-Time Browser Execution</div>
                <p className="text-xs text-slate-400 leading-relaxed">
                  Watch every form fill and page navigation live in Cloud Chromium or Chrome CDP, with instant manual takeover for CAPTCHAs and OTPs.
                </p>
              </div>
            </div>
            <div className="py-4 grid grid-cols-12 gap-3 items-baseline">
              <span className="col-span-2 font-mono text-xs text-blue-300">02</span>
              <div className="col-span-10 space-y-1">
                <div className="text-sm font-semibold text-white">Human Approval Before Every Submit</div>
                <p className="text-xs text-slate-400 leading-relaxed">
                  Workflows pause automatically at missing fields, OCR conflicts, and final review screens so staff confirm every action.
                </p>
              </div>
            </div>
            <div className="py-4 grid grid-cols-12 gap-3 items-baseline">
              <span className="col-span-2 font-mono text-xs text-blue-300">03</span>
              <div className="col-span-10 space-y-1">
                <div className="text-sm font-semibold text-white">Isolated Per-Student Dossiers</div>
                <p className="text-xs text-slate-400 leading-relaxed">
                  Student records, resized photographs, encrypted credentials, and official downloaded invoices stay scoped strictly to your workspace.
                </p>
              </div>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400">
          <span>FLOW Administrative Automation Platform</span>
          <span>Encrypted Vault · Audit Logging</span>
        </div>
      </section>

      {/* Right Authentication Form Column */}
      <section className="flex-1 flex flex-col justify-between p-6 sm:p-10 lg:p-14 relative">
        <div className="flex items-center justify-end">
          <button
            type="button"
            onClick={() => onToggleTheme(theme === 'light' ? 'dark' : 'light')}
            className="inline-flex items-center gap-2 px-3 py-1.5 text-xs font-medium text-slate-600 dark:text-slate-300 bg-white dark:bg-[#0E1729] border border-slate-200/90 dark:border-slate-800 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800/80 transition-colors whitespace-nowrap"
          >
            {theme === 'light' ? <Moon className="w-3.5 h-3.5" /> : <Sun className="w-3.5 h-3.5" />}
            <span>{theme === 'light' ? 'Dark Navy' : 'Light Mode'}</span>
          </button>
        </div>

        <div className="w-full max-w-[420px] mx-auto my-8">
          <div className="glass-surface border border-slate-200/90 dark:border-slate-800/90 rounded-2xl shadow-xl shadow-slate-900/[0.04] dark:shadow-black/30 p-7 sm:p-8 space-y-6">
            {/* Segmented Mode Switcher */}
            {mode !== 'reset' ? (
              <div className="space-y-4">
                <div className="grid grid-cols-2 p-1 bg-slate-100/90 dark:bg-slate-900/80 border border-slate-200/70 dark:border-slate-800 rounded-xl">
                  <button
                    type="button"
                    onClick={() => switchMode('signin')}
                    className={`py-2 text-xs font-semibold rounded-lg transition-all whitespace-nowrap ${
                      mode === 'signin'
                        ? 'bg-white dark:bg-[#17233B] text-slate-900 dark:text-white shadow-sm'
                        : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    Sign In
                  </button>
                  <button
                    type="button"
                    onClick={() => switchMode('signup')}
                    className={`py-2 text-xs font-semibold rounded-lg transition-all whitespace-nowrap ${
                      mode === 'signup'
                        ? 'bg-white dark:bg-[#17233B] text-slate-900 dark:text-white shadow-sm'
                        : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    Create Account
                  </button>
                </div>

                <div className="space-y-1">
                  <h2 className="text-xl font-bold tracking-tight text-slate-900 dark:text-white">
                    {mode === 'signin' ? 'Welcome back' : 'Create your FLOW account'}
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                    {mode === 'signin'
                      ? 'Sign in to resume student workflows, OCR records, and live browser sessions.'
                      : 'Set up your isolated administrator workspace in seconds.'}
                  </p>
                </div>
              </div>
            ) : (
              <div className="space-y-3">
                <button
                  type="button"
                  onClick={() => switchMode('signin')}
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white transition-colors"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  Back to Sign In
                </button>
                <div className="space-y-1">
                  <h2 className="text-xl font-bold tracking-tight text-slate-900 dark:text-white">Reset password</h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                    Enter your account email and we will send a secure password reset link.
                  </p>
                </div>
              </div>
            )}

            {/* Inline Actionable Error / Domain Setup Guidance */}
            {authError && (
              <div
                role="alert"
                className="rounded-xl border border-red-200 dark:border-red-900/70 bg-red-50/90 dark:bg-red-950/40 p-3.5 space-y-2.5 text-xs"
              >
                <div className="flex items-start gap-2.5 text-red-800 dark:text-red-200">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-600 dark:text-red-400" />
                  <span className="leading-relaxed font-medium">{authError.message}</span>
                </div>
                {authError.setupGuide && (
                  <div className="pt-2 border-t border-red-200/80 dark:border-red-900/60 space-y-1.5 text-red-900/90 dark:text-red-200/90">
                    <div className="font-semibold">{authError.setupGuide.title}</div>
                    <ol className="list-decimal list-inside space-y-1 text-[11px] leading-relaxed">
                      {authError.setupGuide.steps.map((step) => (
                        <li key={step}>{step}</li>
                      ))}
                    </ol>
                    <a
                      href={authError.setupGuide.consoleUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 pt-1 text-[11px] font-semibold text-blue-700 dark:text-blue-400 hover:underline"
                    >
                      Open Firebase Console Settings
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  </div>
                )}
              </div>
            )}

            {/* Reset Email Confirmation */}
            {resetSent && (
              <div
                role="status"
                className="rounded-xl border border-emerald-200 dark:border-emerald-900/70 bg-emerald-50/90 dark:bg-emerald-950/40 p-3.5 flex items-start gap-2.5 text-xs text-emerald-900 dark:text-emerald-200"
              >
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-600 dark:text-emerald-400" />
                <span className="leading-relaxed">
                  Password reset instructions have been sent to <strong>{email.trim()}</strong>. Check your inbox and spam folder.
                </span>
              </div>
            )}

            {/* Email & Password Form */}
            <form onSubmit={handleEmailSubmit} className="space-y-4" noValidate>
              {mode === 'signup' && (
                <label className="block space-y-1.5">
                  <span className="text-xs font-medium text-slate-700 dark:text-slate-300">Full Name</span>
                  <div className="relative">
                    <User className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      autoComplete="name"
                      required
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      placeholder="Dr. Adaobi Okonkwo"
                      className="w-full pl-9 pr-3 py-2.5 text-sm bg-white dark:bg-[#091122] border border-slate-200 dark:border-slate-700/90 rounded-xl text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600/30 focus:border-blue-600 transition-colors"
                    />
                  </div>
                </label>
              )}

              <label className="block space-y-1.5">
                <span className="text-xs font-medium text-slate-700 dark:text-slate-300">Email Address</span>
                <div className="relative">
                  <Mail className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="email"
                    autoComplete="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="you@institution.edu"
                    className="w-full pl-9 pr-3 py-2.5 text-sm bg-white dark:bg-[#091122] border border-slate-200 dark:border-slate-700/90 rounded-xl text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600/30 focus:border-blue-600 transition-colors"
                  />
                </div>
              </label>

              {mode !== 'reset' && (
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <label htmlFor="auth-password" className="text-xs font-medium text-slate-700 dark:text-slate-300">
                      Password
                    </label>
                    {mode === 'signin' && (
                      <button
                        type="button"
                        onClick={() => switchMode('reset')}
                        className="text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline"
                      >
                        Forgot password?
                      </button>
                    )}
                  </div>
                  <div className="relative">
                    <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      id="auth-password"
                      type={showPassword ? 'text' : 'password'}
                      autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
                      required
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder={mode === 'signup' ? 'Minimum 8 characters' : 'Enter your password'}
                      className="w-full pl-9 pr-10 py-2.5 text-sm bg-white dark:bg-[#091122] border border-slate-200 dark:border-slate-700/90 rounded-xl text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600/30 focus:border-blue-600 transition-colors"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((v) => !v)}
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                  {mode === 'signup' && password.length > 0 && (
                    <div
                      className={`text-[11px] flex items-center gap-1.5 pt-0.5 ${
                        passwordLongEnough ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-500 dark:text-slate-400'
                      }`}
                    >
                      <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                      <span>At least 8 characters ({password.length}/8)</span>
                    </div>
                  )}
                </div>
              )}

              {mode === 'signup' && (
                <label className="block space-y-1.5">
                  <span className="text-xs font-medium text-slate-700 dark:text-slate-300">Confirm Password</span>
                  <div className="relative">
                    <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type={showPassword ? 'text' : 'password'}
                      autoComplete="new-password"
                      required
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      placeholder="Re-enter your password"
                      className="w-full pl-9 pr-3 py-2.5 text-sm bg-white dark:bg-[#091122] border border-slate-200 dark:border-slate-700/90 rounded-xl text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600/30 focus:border-blue-600 transition-colors"
                    />
                  </div>
                </label>
              )}

              <button
                type="submit"
                disabled={submitting || googleBusy}
                className="w-full inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-xl shadow-sm shadow-blue-600/20 transition-all disabled:opacity-50 whitespace-nowrap"
              >
                {submitting ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>
                      {mode === 'signup'
                        ? 'Creating account...'
                        : mode === 'reset'
                          ? 'Sending link...'
                          : 'Signing in...'}
                    </span>
                  </>
                ) : (
                  <>
                    <span>
                      {mode === 'signup'
                        ? 'Create Account'
                        : mode === 'reset'
                          ? 'Send Reset Link'
                          : 'Sign In'}
                    </span>
                    <ArrowRight className="w-4 h-4" />
                  </>
                )}
              </button>
            </form>

            {/* Google Provider Divider + Button */}
            {mode !== 'reset' && (
              <>
                <div className="relative flex items-center">
                  <div className="flex-1 border-t border-slate-200 dark:border-slate-800" />
                  <span className="px-3 text-[11px] font-medium text-slate-400 dark:text-slate-500">
                    or continue with
                  </span>
                  <div className="flex-1 border-t border-slate-200 dark:border-slate-800" />
                </div>

                <button
                  type="button"
                  disabled={googleBusy || submitting}
                  onClick={() => void handleGoogleAuth()}
                  className="w-full inline-flex items-center justify-center gap-2.5 px-4 py-2.5 text-sm font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-[#091122] hover:bg-slate-50 dark:hover:bg-slate-900 border border-slate-200 dark:border-slate-700/90 rounded-xl transition-colors disabled:opacity-50 whitespace-nowrap"
                >
                  {googleBusy ? <Loader2 className="w-4 h-4 animate-spin" /> : <GoogleMark />}
                  <span>Continue with Google</span>
                </button>
              </>
            )}
          </div>

          <p className="mt-5 text-center text-xs text-slate-400 dark:text-slate-500 leading-relaxed">
            Student dossiers, portal credentials, and workflow checkpoints are isolated strictly to your authenticated workspace.
          </p>
        </div>

        <div className="text-center lg:text-right text-[11px] text-slate-400 dark:text-slate-500">
          Secured with Firebase Authentication &amp; AES-256-GCM Credential Encryption
        </div>
      </section>
    </div>
  );
}
