import React, { createContext, useContext, useEffect, useState } from 'react';
import {
  User,
  onAuthStateChanged,
  signInWithPopup,
  signOut as firebaseSignOut,
} from 'firebase/auth';
import {
  Timestamp,
  collection,
  deleteDoc,
  doc,
  onSnapshot,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import {
  BOOTSTRAP_ADMIN_EMAIL,
  DISPLAY_NAME_MAX_LENGTH,
  NOTE_MAX_LENGTH,
  OperationType,
  auth,
  db,
  googleProvider,
  handleFirestoreError,
  hashEmail,
  normalizeEmail,
} from '../firebase';

export interface AllowedUserDoc {
  id: string;
  email: string;
  displayName: string;
  role: 'user' | 'admin';
  enabled: boolean;
  addedByUid: string;
  addedByEmail: string;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface AccessRequestDoc {
  id: string;
  uid: string;
  email: string;
  displayName: string;
  note: string;
  status: 'pending' | 'approved' | 'rejected';
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

interface AuthContextValue {
  user: User | null;
  authLoading: boolean;
  accessLoading: boolean;
  isAuthorized: boolean;
  isAdmin: boolean;
  isBootstrapAdmin: boolean;
  allowlistEntry: AllowedUserDoc | null;
  myAccessRequest: AccessRequestDoc | null;
  pendingRequestCount: number;
  authError: string | null;
  signInWithGoogle: () => Promise<void>;
  signOut: () => Promise<void>;
  submitAccessRequest: (displayName: string, note: string) => Promise<void>;
  withdrawAccessRequest: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [accessLoading, setAccessLoading] = useState(false);
  const [allowlistEntry, setAllowlistEntry] = useState<AllowedUserDoc | null>(null);
  const [hasAdminDoc, setHasAdminDoc] = useState(false);
  const [myAccessRequest, setMyAccessRequest] = useState<AccessRequestDoc | null>(null);
  const [pendingRequestCount, setPendingRequestCount] = useState(0);
  const [authError, setAuthError] = useState<string | null>(null);
  const [fatalError, setFatalError] = useState<Error | null>(null);

  if (fatalError) {
    throw fatalError;
  }

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (nextUser) => {
      setUser(nextUser);
      setAuthLoading(false);
      setAuthError(null);
      if (!nextUser) {
        setAllowlistEntry(null);
        setHasAdminDoc(false);
        setMyAccessRequest(null);
        setPendingRequestCount(0);
        setAccessLoading(false);
      }
    });
    return () => unsub();
  }, []);

  const normalizedUserEmail = user?.email ? normalizeEmail(user.email) : '';
  const isVerified = Boolean(user && user.emailVerified && normalizedUserEmail);
  const isBootstrapAdmin = isVerified && normalizedUserEmail === BOOTSTRAP_ADMIN_EMAIL;

  // Listen to own allowlist document, own admin registry document, and own access request
  useEffect(() => {
    if (!user || !isVerified) {
      setAllowlistEntry(null);
      setHasAdminDoc(false);
      setMyAccessRequest(null);
      setAccessLoading(false);
      return;
    }

    let cancelled = false;
    let unsubAllowlist: (() => void) | null = null;
    let unsubAdminDoc: (() => void) | null = null;
    let unsubRequest: (() => void) | null = null;

    setAccessLoading(!isBootstrapAdmin);

    void hashEmail(normalizedUserEmail).then((emailHash) => {
      if (cancelled) return;

      let allowlistReady = false;
      let adminDocReady = isBootstrapAdmin;

      const checkReady = () => {
        if (allowlistReady && adminDocReady) {
          setAccessLoading(false);
        }
      };

      const allowPath = `allowed_users/${emailHash}`;
      unsubAllowlist = onSnapshot(
        doc(db, 'allowed_users', emailHash),
        (snap) => {
          if (snap.exists()) {
            const d = snap.data();
            setAllowlistEntry({
              id: snap.id,
              email: String(d.email ?? ''),
              displayName: String(d.displayName ?? ''),
              role: d.role === 'admin' ? 'admin' : 'user',
              enabled: Boolean(d.enabled),
              addedByUid: String(d.addedByUid ?? ''),
              addedByEmail: String(d.addedByEmail ?? ''),
              createdAt: d.createdAt ?? null,
              updatedAt: d.updatedAt ?? null,
            });
          } else {
            setAllowlistEntry(null);
          }
          allowlistReady = true;
          checkReady();
        },
        (error) => {
          try {
            handleFirestoreError(error, OperationType.GET, allowPath);
          } catch (e) {
            setFatalError(e instanceof Error ? e : new Error(String(e)));
          }
        }
      );

      if (!isBootstrapAdmin) {
        const adminPath = `admins/${user.uid}`;
        unsubAdminDoc = onSnapshot(
          doc(db, 'admins', user.uid),
          (snap) => {
            setHasAdminDoc(snap.exists());
            adminDocReady = true;
            checkReady();
          },
          (error) => {
            try {
              handleFirestoreError(error, OperationType.GET, adminPath);
            } catch (e) {
              setFatalError(e instanceof Error ? e : new Error(String(e)));
            }
          }
        );

        const reqPath = `access_requests/${user.uid}`;
        unsubRequest = onSnapshot(
          doc(db, 'access_requests', user.uid),
          (snap) => {
            if (snap.exists()) {
              const d = snap.data();
              setMyAccessRequest({
                id: snap.id,
                uid: String(d.uid ?? ''),
                email: String(d.email ?? ''),
                displayName: String(d.displayName ?? ''),
                note: String(d.note ?? ''),
                status:
                  d.status === 'approved' || d.status === 'rejected' ? d.status : 'pending',
                createdAt: d.createdAt ?? null,
                updatedAt: d.updatedAt ?? null,
              });
            } else {
              setMyAccessRequest(null);
            }
          },
          (error) => {
            try {
              handleFirestoreError(error, OperationType.GET, reqPath);
            } catch (e) {
              setFatalError(e instanceof Error ? e : new Error(String(e)));
            }
          }
        );
      }
    });

    return () => {
      cancelled = true;
      unsubAllowlist?.();
      unsubAdminDoc?.();
      unsubRequest?.();
    };
  }, [user, isVerified, isBootstrapAdmin, normalizedUserEmail]);

  const isAdmin =
    isBootstrapAdmin ||
    hasAdminDoc ||
    Boolean(allowlistEntry && allowlistEntry.enabled && allowlistEntry.role === 'admin');

  const isAuthorized =
    isAdmin || Boolean(allowlistEntry && allowlistEntry.enabled);

  // Admins listen for pending access request count badge
  useEffect(() => {
    if (!user || !isAdmin) {
      setPendingRequestCount(0);
      return;
    }

    const reqColPath = 'access_requests';
    const unsub = onSnapshot(
      collection(db, reqColPath),
      (snapshot) => {
        let count = 0;
        snapshot.forEach((docSnap) => {
          if (docSnap.data().status === 'pending') {
            count += 1;
          }
        });
        setPendingRequestCount(count);
      },
      (error) => {
        try {
          handleFirestoreError(error, OperationType.LIST, reqColPath);
        } catch (e) {
          setFatalError(e instanceof Error ? e : new Error(String(e)));
        }
      }
    );

    return () => unsub();
  }, [user, isAdmin]);

  const signInWithGoogle = async () => {
    setAuthError(null);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err: unknown) {
      const code =
        typeof err === 'object' && err !== null && 'code' in err
          ? String((err as { code?: unknown }).code)
          : '';
      if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
        setAuthError('已取消 Google 登入視窗。');
      } else if (code === 'auth/popup-blocked') {
        setAuthError('瀏覽器封鎖了登入視窗，請允許彈出視窗後再試一次。');
      } else if (code === 'auth/unauthorized-domain') {
        setAuthError('目前網址尚未加入 Firebase 授權網域，請聯繫系統管理員設定。');
      } else {
        setAuthError('Google 登入失敗，請檢查網路連線後重試。');
      }
    }
  };

  const signOut = async () => {
    setAuthError(null);
    await firebaseSignOut(auth);
  };

  const submitAccessRequest = async (displayName: string, note: string) => {
    if (!user || !isVerified) return;
    const cleanName = displayName.trim().slice(0, DISPLAY_NAME_MAX_LENGTH);
    const cleanNote = note.trim().slice(0, NOTE_MAX_LENGTH);
    const path = `access_requests/${user.uid}`;
    const docRef = doc(db, 'access_requests', user.uid);

    try {
      if (myAccessRequest && myAccessRequest.status === 'pending') {
        await updateDoc(docRef, {
          displayName: cleanName,
          note: cleanNote,
          updatedAt: serverTimestamp(),
        });
      } else {
        await setDoc(docRef, {
          uid: user.uid,
          email: normalizedUserEmail,
          displayName: cleanName,
          note: cleanNote,
          status: 'pending',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
    } catch (error) {
      handleFirestoreError(
        error,
        myAccessRequest ? OperationType.UPDATE : OperationType.CREATE,
        path
      );
    }
  };

  const withdrawAccessRequest = async () => {
    if (!user || !myAccessRequest || myAccessRequest.status !== 'pending') return;
    const path = `access_requests/${user.uid}`;
    try {
      await deleteDoc(doc(db, 'access_requests', user.uid));
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, path);
    }
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        authLoading,
        accessLoading,
        isAuthorized,
        isAdmin,
        isBootstrapAdmin,
        allowlistEntry,
        myAccessRequest,
        pendingRequestCount,
        authError,
        signInWithGoogle,
        signOut,
        submitAccessRequest,
        withdrawAccessRequest,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside AuthProvider');
  }
  return ctx;
}
