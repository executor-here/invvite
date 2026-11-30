import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import {
  linkWithPopup,
  onAuthStateChanged,
  signInAnonymously,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import { auth, googleAuthProvider } from '../lib/firebase';

interface AuthContextValue {
  user: User | null;
  isAnonymous: boolean;
  isSignedIn: boolean;
  loading: boolean;
  authError: string | null;
  signInWithGoogle: () => Promise<void>;
  logOut: () => Promise<void>;
  getIdToken: () => Promise<string | null>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [authError, setAuthError] = useState<string | null>(null);
  const anonAttemptedRef = useRef(false);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (nextUser) => {
      if (nextUser) {
        setUser(nextUser);
        setLoading(false);
        return;
      }

      setUser(null);
      if (!anonAttemptedRef.current) {
        anonAttemptedRef.current = true;
        void signInAnonymously(auth)
          .catch((error) => {
            console.warn('Anonymous Firebase session unavailable:', error);
            setLoading(false);
          });
      } else {
        setLoading(false);
      }
    });
    return () => unsubscribe();
  }, []);

  const signInWithGoogle = useCallback(async () => {
    setAuthError(null);
    try {
      if (auth.currentUser && auth.currentUser.isAnonymous) {
        try {
          await linkWithPopup(auth.currentUser, googleAuthProvider);
          return;
        } catch (linkError) {
          const code = (linkError as { code?: string })?.code;
          if (
            code === 'auth/credential-already-in-use' ||
            code === 'auth/email-already-in-use' ||
            code === 'auth/provider-already-linked'
          ) {
            await signInWithPopup(auth, googleAuthProvider);
            return;
          }
          throw linkError;
        }
      }
      await signInWithPopup(auth, googleAuthProvider);
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Sign-in could not be completed.';
      setAuthError(msg);
    }
  }, []);

  const logOut = useCallback(async () => {
    setAuthError(null);
    anonAttemptedRef.current = false;
    await signOut(auth);
  }, []);

  const getIdToken = useCallback(async () => {
    if (!auth.currentUser) {
      try {
        const cred = await signInAnonymously(auth);
        return cred.user.getIdToken();
      } catch {
        return null;
      }
    }
    return auth.currentUser.getIdToken();
  }, []);

  const isAnonymous = Boolean(user?.isAnonymous);
  const isSignedIn = Boolean(user && !user.isAnonymous);

  return (
    <AuthContext.Provider
      value={{
        user,
        isAnonymous,
        isSignedIn,
        loading,
        authError,
        signInWithGoogle,
        logOut,
        getIdToken,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside AuthProvider');
  }
  return ctx;
}
