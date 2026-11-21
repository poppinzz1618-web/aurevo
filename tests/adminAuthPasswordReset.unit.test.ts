import { afterEach, describe, expect, it, vi } from 'vitest';

class MockFirebaseError extends Error {
  code: string;
  constructor(code: string, message = code) {
    super(message);
    this.code = code;
  }
}

describe('Admin & Owner Password Setup/Reset Flow (non-enumerating)', () => {
  afterEach(() => {
    vi.doUnmock('firebase/app');
    vi.doUnmock('firebase/auth');
    vi.doUnmock('../src/lib/firebase/app');
    vi.resetModules();
  });

  it('dispatches sendPasswordResetEmail for a valid trimmed email without creating users', async () => {
    vi.resetModules();
    const sendPasswordResetEmailMock = vi.fn().mockResolvedValue(undefined);
    const mockAuth = { name: 'mock-auth' };

    vi.doMock('firebase/app', () => ({
      FirebaseError: MockFirebaseError,
    }));
    vi.doMock('firebase/auth', () => ({
      onAuthStateChanged: vi.fn(),
      reload: vi.fn(),
      sendEmailVerification: vi.fn(),
      sendPasswordResetEmail: sendPasswordResetEmailMock,
      signInWithEmailAndPassword: vi.fn(),
      signOut: vi.fn(),
    }));
    vi.doMock('../src/lib/firebase/app', () => ({
      getFirebaseServices: () => ({ auth: mockAuth }),
    }));

    const { requestPasswordReset } = await import('../src/lib/firebase/auth');
    const result = await requestPasswordReset('  aurevo.admin.team@gmail.com  ');

    expect(sendPasswordResetEmailMock).toHaveBeenCalledTimes(1);
    expect(sendPasswordResetEmailMock).toHaveBeenCalledWith(
      mockAuth,
      'aurevo.admin.team@gmail.com'
    );
    expect(result).toEqual({
      ok: true,
      data: { sentTo: 'aurevo.admin.team@gmail.com' },
    });
  });

  it('masks auth/user-not-found as identical success to prevent account enumeration', async () => {
    vi.resetModules();
    const sendPasswordResetEmailMock = vi
      .fn()
      .mockRejectedValue(new MockFirebaseError('auth/user-not-found'));
    const mockAuth = { name: 'mock-auth' };

    vi.doMock('firebase/app', () => ({
      FirebaseError: MockFirebaseError,
    }));
    vi.doMock('firebase/auth', () => ({
      onAuthStateChanged: vi.fn(),
      reload: vi.fn(),
      sendEmailVerification: vi.fn(),
      sendPasswordResetEmail: sendPasswordResetEmailMock,
      signInWithEmailAndPassword: vi.fn(),
      signOut: vi.fn(),
    }));
    vi.doMock('../src/lib/firebase/app', () => ({
      getFirebaseServices: () => ({ auth: mockAuth }),
    }));

    const { requestPasswordReset } = await import('../src/lib/firebase/auth');
    const result = await requestPasswordReset('unknown-user@example.com');

    expect(result).toEqual({
      ok: true,
      data: { sentTo: 'unknown-user@example.com' },
    });
  });

  it('rejects malformed email addresses locally before invoking Firebase Auth', async () => {
    vi.resetModules();
    const sendPasswordResetEmailMock = vi.fn();

    vi.doMock('firebase/app', () => ({
      FirebaseError: MockFirebaseError,
    }));
    vi.doMock('firebase/auth', () => ({
      onAuthStateChanged: vi.fn(),
      reload: vi.fn(),
      sendEmailVerification: vi.fn(),
      sendPasswordResetEmail: sendPasswordResetEmailMock,
      signInWithEmailAndPassword: vi.fn(),
      signOut: vi.fn(),
    }));
    vi.doMock('../src/lib/firebase/app', () => ({
      getFirebaseServices: () => ({ auth: {} }),
    }));

    const { requestPasswordReset } = await import('../src/lib/firebase/auth');
    const result = await requestPasswordReset('not-an-email');

    expect(sendPasswordResetEmailMock).not.toHaveBeenCalled();
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe('INVALID_ARGUMENT');
    }
  });

  it('returns neutral rate-limit feedback for auth/too-many-requests without revealing account presence', async () => {
    vi.resetModules();
    const sendPasswordResetEmailMock = vi
      .fn()
      .mockRejectedValue(new MockFirebaseError('auth/too-many-requests'));

    vi.doMock('firebase/app', () => ({
      FirebaseError: MockFirebaseError,
    }));
    vi.doMock('firebase/auth', () => ({
      onAuthStateChanged: vi.fn(),
      reload: vi.fn(),
      sendEmailVerification: vi.fn(),
      sendPasswordResetEmail: sendPasswordResetEmailMock,
      signInWithEmailAndPassword: vi.fn(),
      signOut: vi.fn(),
    }));
    vi.doMock('../src/lib/firebase/app', () => ({
      getFirebaseServices: () => ({ auth: {} }),
    }));

    const { requestPasswordReset } = await import('../src/lib/firebase/auth');
    const result = await requestPasswordReset('aurevo.admin.team@gmail.com');

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe('TOO_MANY_REQUESTS');
      expect(result.error.message).not.toMatch(/not found|no user|exists/i);
    }
  });
});
