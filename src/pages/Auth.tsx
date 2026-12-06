import React, { useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { Button } from '@/components/ui/button';
import { authRedirectUrl } from '@/lib/publicBase';
import { useNavigate } from 'react-router-dom';

const Auth: React.FC = () => {
  const [isLogin, setIsLogin] = useState(true);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const navigate = useNavigate();

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError('');
    setMessage('');

    if (isLogin) {
      const { error } = await supabase.auth.signInWithPassword({ email, password });
      if (error) setError(error.message);
      else navigate('/');
    } else {
      const { error } = await supabase.auth.signUp({
        email,
        password,
        options: { emailRedirectTo: authRedirectUrl() },
      });
      if (error) setError(error.message);
      else setMessage('Check your email to confirm your account.');
    }
    setLoading(false);
  };

  return (
    <div className="min-h-screen flex flex-col items-center justify-center p-8"
      style={{ background: 'linear-gradient(135deg, #06060e 0%, #0d0d20 50%, #0a0a18 100%)' }}>
      <h1 className="text-3xl font-black tracking-widest mb-2"
        style={{
          background: 'linear-gradient(90deg, #00BBFF, #FF00AA)',
          WebkitBackgroundClip: 'text',
          WebkitTextFillColor: 'transparent',
        }}>
        SDVX WEB
      </h1>
      <p className="text-xs tracking-[0.3em] mb-8" style={{ color: '#445' }}>
        {isLogin ? 'SIGN IN' : 'CREATE ACCOUNT'}
      </p>

      <form onSubmit={handleSubmit} className="w-full max-w-sm flex flex-col gap-4">
        <input
          type="email"
          value={email}
          onChange={e => setEmail(e.target.value)}
          placeholder="Email"
          required
          className="px-4 py-3 rounded-lg text-sm"
          style={{ background: '#111', border: '1px solid #222', color: '#FFF', outline: 'none' }}
        />
        <input
          type="password"
          value={password}
          onChange={e => setPassword(e.target.value)}
          placeholder="Password"
          required
          minLength={6}
          className="px-4 py-3 rounded-lg text-sm"
          style={{ background: '#111', border: '1px solid #222', color: '#FFF', outline: 'none' }}
        />
        {error && <p className="text-xs text-red-400">{error}</p>}
        {message && <p className="text-xs text-green-400">{message}</p>}
        <Button
          type="submit"
          disabled={loading}
          className="py-3 font-bold tracking-wider"
          style={{ background: 'linear-gradient(135deg, #00BBFF, #0088CC)', border: 'none', color: '#FFF' }}
        >
          {loading ? 'Loading...' : isLogin ? 'SIGN IN' : 'SIGN UP'}
        </Button>
        <button
          type="button"
          onClick={() => { setIsLogin(!isLogin); setError(''); setMessage(''); }}
          className="text-xs underline"
          style={{ color: '#556' }}
        >
          {isLogin ? "Don't have an account? Sign up" : 'Already have an account? Sign in'}
        </button>
        <button
          type="button"
          onClick={() => navigate('/')}
          className="text-xs"
          style={{ color: '#334' }}
        >
          Continue without account →
        </button>
      </form>
    </div>
  );
};

export default Auth;
