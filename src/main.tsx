import { StrictMode, useEffect, useState, type FormEvent } from 'react'
import { createRoot } from 'react-dom/client'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { BrowserRouter } from 'react-router-dom'
import './index.css'
import App from './App.tsx'
import { authClient } from './lib/auth-client'
import { useWorkspaceStore } from './stores/workspace'
import { useAiStore } from './stores/ai'
import { WorkspaceProvider } from './components/WorkspaceSelection'

function AuthScreen() {
  const [isRegistering, setIsRegistering] = useState(false)
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [isSubmitting, setIsSubmitting] = useState(false)

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setError('')
    setIsSubmitting(true)
    try {
      const result = isRegistering
        ? await authClient.signUp.email({ name: name.trim(), email: email.trim(), password })
        : await authClient.signIn.email({ email: email.trim(), password })
      if (result.error) setError(result.error.message ?? 'Authentication failed.')
    } catch (submitError) {
      setError(submitError instanceof Error ? submitError.message : 'Authentication failed.')
    } finally {
      setIsSubmitting(false)
    }
  }

  return (
    <main className="auth-page">
      <section className="auth-card">
        <div className="auth-brand">FRAME<span>WORK</span></div>
        <p className="auth-kicker">STORYBOARD STUDIO</p>
        <h1>{isRegistering ? 'Create your account' : 'Welcome back'}</h1>
        <p className="auth-description">
          {isRegistering
            ? 'Create an account to keep your scripts and storyboards in your database.'
            : 'Sign in to continue working on your scripts.'}
        </p>
        <form className="auth-form" onSubmit={(event) => void submit(event)}>
          {isRegistering && (
            <label>
              NAME
              <input
                autoComplete="name"
                required
                value={name}
                onChange={(event) => setName(event.target.value)}
              />
            </label>
          )}
          <label>
            EMAIL
            <input
              type="email"
              autoComplete="email"
              required
              value={email}
              onChange={(event) => setEmail(event.target.value)}
            />
          </label>
          <label>
            PASSWORD
            <input
              type="password"
              autoComplete={isRegistering ? 'new-password' : 'current-password'}
              minLength={isRegistering ? 12 : undefined}
              required
              value={password}
              onChange={(event) => setPassword(event.target.value)}
            />
            {isRegistering && <small>Use at least 12 characters.</small>}
          </label>
          {error && <p className="auth-error" role="alert">{error}</p>}
          <button className="auth-submit" type="submit" disabled={isSubmitting}>
            {isSubmitting ? 'Please wait…' : isRegistering ? 'Create account' : 'Sign in'}
          </button>
        </form>
        <p className="auth-toggle">
          {isRegistering ? 'Already have an account?' : 'New to Storyboard Studio?'}
          {' '}
          <button
            type="button"
            onClick={() => {
              setIsRegistering((current) => !current)
              setError('')
            }}
          >
            {isRegistering ? 'Sign in' : 'Create account'}
          </button>
        </p>
        <p className="auth-local-note">Your account and session are stored in this app’s PostgreSQL database.</p>
      </section>
    </main>
  )
}

function Workspace({ user }: { user: { name: string; email: string } }) {
  const [queryClient] = useState(() => new QueryClient({
    defaultOptions: {
      queries: { staleTime: Infinity, gcTime: Infinity, retry: false },
    },
  }))
  useEffect(() => () => {
    useWorkspaceStore.getState().reset()
    useAiStore.getState().reset()
  }, [])

  return <QueryClientProvider client={queryClient}><WorkspaceProvider><BrowserRouter><App user={user} /></BrowserRouter></WorkspaceProvider></QueryClientProvider>
}

function AuthenticatedApp() {
  const { data: session, isPending, error } = authClient.useSession()
  if (isPending) return <div className="auth-loading">Loading your workspace…</div>
  if (error) return <div className="auth-loading" role="alert">Could not check your session: {error.message}</div>
  return session
    ? <Workspace key={session.user.id} user={{ name: session.user.name, email: session.user.email }} />
    : <AuthScreen />
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <AuthenticatedApp />
  </StrictMode>,
)
