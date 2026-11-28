import React, { useEffect, useRef, useState } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import './AuthPage.scss';

const getAuthErrorMessage = (error) => {
    switch (error?.code) {
        case 'auth/invalid-credential':
        case 'auth/wrong-password':
        case 'auth/user-not-found':
        case 'auth/invalid-login-credentials':
            return 'Incorrect email or password.';
        case 'auth/email-already-in-use':
            return 'An account with this email already exists. Sign in instead.';
        case 'auth/weak-password':
            return 'Password must be at least 8 characters.';
        case 'auth/invalid-email':
            return 'Enter a valid email address.';
        case 'auth/too-many-requests':
            return 'Too many attempts. Please wait a moment and try again.';
        case 'auth/network-request-failed':
            return 'Network error. Check your connection and try again.';
        case 'auth/account-exists-with-different-credential':
        case 'auth/credential-already-in-use':
            return 'An account with this email already exists — sign in with the method you used before.';
        case 'auth/operation-not-allowed':
            return "This sign-in method isn't available right now. Please choose another.";
        case 'auth/popup-closed-by-user':
        case 'auth/cancelled-popup-request':
        case 'auth/user-cancelled':
        case 'auth/redirect-cancelled-by-user':
            return 'Sign-in was cancelled. Choose a method to try again.';
        case 'auth/unauthorized-domain':
            return "Sign-in isn't available on this web address.";
        case 'auth/user-disabled':
            return 'This account has been disabled.';
        case 'auth/web-storage-unsupported':
            return 'Your browser is blocking sign-in storage. Allow cookies for this site and try again.';
        default:
            return 'Something went wrong. Please try again.';
    }
};

function AuthPage() {
    const {
        user,
        needsEmailVerification,
        isPasswordUser,
        redirectError,
        clearRedirectError,
        signInWithGoogle,
        signInWithMicrosoft,
        signInWithEmail,
        signUpWithEmail,
        resetPassword,
        resendVerification,
        refreshVerification,
        logout
    } = useAuth();
    const navigate = useNavigate();
    const location = useLocation();

    const [mode, setMode] = useState('signin'); // 'signin' | 'signup' | 'reset'
    const [name, setName] = useState('');
    const [email, setEmail] = useState('');
    const [password, setPassword] = useState('');
    const [submitting, setSubmitting] = useState(false);
    const [error, setError] = useState('');
    const [notice, setNotice] = useState('');
    const [resendDisabled, setResendDisabled] = useState(false);
    const [verificationSent, setVerificationSent] = useState(false);
    const resendTimer = useRef(null);

    const oauthError = redirectError ? getAuthErrorMessage(redirectError) : '';

    useEffect(() => () => clearTimeout(resendTimer.current), []);
    // A failed redirect's error belongs to that visit; don't show it again next time
    useEffect(() => clearRedirectError, [clearRedirectError]);

    // After login, redirect to where they came from or home
    const from = location.state?.from?.pathname || sessionStorage.getItem('authRedirectPath') || '/';

    useEffect(() => {
        if (user && !needsEmailVerification) {
            sessionStorage.removeItem('authRedirectPath');
            navigate(from, { replace: true });
        }
    }, [user, needsEmailVerification, navigate, from]);

    const handleGoogleSignIn = async () => {
        setError(''); setNotice(''); clearRedirectError();
        try {
            sessionStorage.setItem('authRedirectPath', from);
            await signInWithGoogle();
        } catch (error) {
            console.error(error);
            setError(getAuthErrorMessage(error));
        }
    };

    const handleMicrosoftSignIn = async () => {
        setError(''); setNotice(''); clearRedirectError();
        try {
            sessionStorage.setItem('authRedirectPath', from);
            await signInWithMicrosoft();
        } catch (error) {
            console.error(error);
            setError(getAuthErrorMessage(error));
        }
    };

    const switchMode = (nextMode) => {
        setMode(nextMode);
        setError('');
        setNotice('');
        clearRedirectError();
    };

    const handleEmailSubmit = async (e) => {
        e.preventDefault();
        setError('');
        setNotice('');
        clearRedirectError();

        if (mode === 'signup' && password.length < 8) {
            setError(getAuthErrorMessage({ code: 'auth/weak-password' }));
            return;
        }

        setSubmitting(true);
        try {
            if (mode === 'reset') {
                await resetPassword(email);
                setNotice(`If an account exists for ${email.trim()}, a reset link is on its way.`);
            } else {
                sessionStorage.setItem('authRedirectPath', from);
                if (mode === 'signup') {
                    await signUpWithEmail(name, email, password);
                } else {
                    await signInWithEmail(email, password);
                }
            }
        } catch (err) {
            console.error(err);
            if (mode === 'reset' && err?.code === 'auth/user-not-found') {
                setNotice(`If an account exists for ${email.trim()}, a reset link is on its way.`);
            } else {
                setError(getAuthErrorMessage(err));
            }
        } finally {
            setSubmitting(false);
        }
    };

    const handleVerified = async () => {
        setError('');
        setNotice('');
        setSubmitting(true);
        try {
            const verified = await refreshVerification();
            if (!verified) {
                setError("We couldn't confirm verification yet. Check your inbox (and spam folder), then try again.");
            }
        } catch (err) {
            console.error(err);
            setError(getAuthErrorMessage(err));
        } finally {
            setSubmitting(false);
        }
    };

    const handleResend = async () => {
        setError('');
        setNotice('');
        setResendDisabled(true);
        clearTimeout(resendTimer.current);
        resendTimer.current = setTimeout(() => setResendDisabled(false), 30000);
        try {
            await resendVerification();
            setNotice('A new link is on its way.');
        } catch (err) {
            console.error(err);
            setError(getAuthErrorMessage(err));
        }
    };

    const handleSendLink = async () => {
        setError('');
        setNotice('');
        setResendDisabled(true);
        clearTimeout(resendTimer.current);
        resendTimer.current = setTimeout(() => setResendDisabled(false), 30000);
        try {
            await resendVerification();
            setVerificationSent(true);
        } catch (err) {
            console.error(err);
            setError(getAuthErrorMessage(err));
        }
    };

    const handleSwitchAccount = () => {
        setVerificationSent(false);
        setError('');
        setNotice('');
        clearRedirectError();
        logout();
    };

    if (user && needsEmailVerification && !user.email) {
        return (
            <div className="auth-page">
                <div className="auth-container">
                    <h2>EMAIL REQUIRED</h2>
                    <p>Your Microsoft account didn't share an email address, and the House needs one to reply to your request. Sign in with Google or email instead.</p>

                    <div className="auth-buttons">
                        <button type="button" className="auth-btn primary" onClick={handleSwitchAccount}>
                            USE A DIFFERENT ACCOUNT
                        </button>
                    </div>

                    <div className="auth-form">
                        {error && <p className="auth-error" role="alert">{error}</p>}
                    </div>
                </div>
            </div>
        );
    }

    if (user && needsEmailVerification) {
        const linkSent = isPasswordUser || verificationSent;
        return (
            <div className="auth-page">
                <div className="auth-container">
                    <h2>VERIFY YOUR EMAIL</h2>
                    {linkSent ? (
                        <p>We sent a verification link to {user.email}. Open it, then return here to continue.</p>
                    ) : (
                        <p>Confirm {user.email} to continue. The House replies to requests at this address, so we'll send a verification link there first.</p>
                    )}

                    <div className="auth-buttons">
                        {linkSent ? (
                            <>
                                <button
                                    type="button"
                                    className="auth-btn primary"
                                    onClick={handleVerified}
                                    disabled={submitting}
                                >
                                    {submitting ? 'PLEASE WAIT…' : "I'VE VERIFIED — CONTINUE"}
                                </button>
                                <button
                                    type="button"
                                    className="auth-btn secondary"
                                    onClick={handleResend}
                                    disabled={resendDisabled}
                                >
                                    RESEND LINK
                                </button>
                            </>
                        ) : (
                            <button
                                type="button"
                                className="auth-btn primary"
                                onClick={handleSendLink}
                                disabled={resendDisabled}
                            >
                                SEND VERIFICATION LINK
                            </button>
                        )}
                    </div>

                    <div className="auth-form">
                        {error && <p className="auth-error" role="alert">{error}</p>}
                        {notice && <p className="auth-notice">{notice}</p>}
                        <div className="auth-links">
                            <button type="button" className="auth-link" onClick={handleSwitchAccount}>
                                Use a different account
                            </button>
                        </div>
                    </div>
                </div>
            </div>
        );
    }

    return (
        <div className="auth-page">
            <div className="auth-container">
                <h2>IDENTIFICATION REQUIRED</h2>
                <p>Please authenticate to submit an acquisition request to the House.</p>
                
                <div className="auth-buttons">
                    <button className="auth-btn google-btn" onClick={handleGoogleSignIn}>
                        <svg viewBox="0 0 24 24" width="24" height="24" xmlns="http://www.w3.org/2000/svg">
                            <path d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" fill="#4285F4"/>
                            <path d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" fill="#34A853"/>
                            <path d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z" fill="#FBBC05"/>
                            <path d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" fill="#EA4335"/>
                        </svg>
                        Continue with Google
                    </button>

                    <button className="auth-btn microsoft-btn" onClick={handleMicrosoftSignIn}>
                        <svg viewBox="0 0 24 24" width="24" height="24" xmlns="http://www.w3.org/2000/svg">
                            <rect x="1" y="1" width="10" height="10" fill="#F25022"/>
                            <rect x="13" y="1" width="10" height="10" fill="#7FBA00"/>
                            <rect x="1" y="13" width="10" height="10" fill="#00A4EF"/>
                            <rect x="13" y="13" width="10" height="10" fill="#FFB900"/>
                        </svg>
                        Continue with Microsoft
                    </button>
                </div>

                <div className="auth-divider"><span>OR</span></div>

                <form className="auth-form" onSubmit={handleEmailSubmit}>
                    {mode === 'signup' && (
                        <input
                            type="text"
                            placeholder="Full name"
                            autoComplete="name"
                            required
                            value={name}
                            onChange={(e) => setName(e.target.value)}
                        />
                    )}
                    <input
                        type="email"
                        placeholder="Email"
                        autoComplete="email"
                        required
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                    />
                    {mode !== 'reset' && (
                        <input
                            type="password"
                            placeholder="Password"
                            autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
                            required
                            minLength={mode === 'signup' ? 8 : undefined}
                            value={password}
                            onChange={(e) => setPassword(e.target.value)}
                        />
                    )}

                    {(error || oauthError) && <p className="auth-error" role="alert">{error || oauthError}</p>}
                    {notice && <p className="auth-notice">{notice}</p>}

                    <button type="submit" className="auth-btn primary" disabled={submitting}>
                        {submitting
                            ? 'PLEASE WAIT…'
                            : mode === 'signup'
                                ? 'CREATE ACCOUNT'
                                : mode === 'reset'
                                    ? 'SEND RESET LINK'
                                    : 'SIGN IN'}
                    </button>

                    <div className="auth-links">
                        {mode === 'signin' && (
                            <>
                                <button type="button" className="auth-link" onClick={() => switchMode('reset')}>
                                    Forgot password?
                                </button>
                                <button type="button" className="auth-link" onClick={() => switchMode('signup')}>
                                    Create an account
                                </button>
                            </>
                        )}
                        {mode === 'signup' && (
                            <button type="button" className="auth-link" onClick={() => switchMode('signin')}>
                                Already have an account? Sign in
                            </button>
                        )}
                        {mode === 'reset' && (
                            <button type="button" className="auth-link" onClick={() => switchMode('signin')}>
                                Back to sign in
                            </button>
                        )}
                    </div>
                </form>
            </div>
        </div>
    );
}

export default AuthPage;
