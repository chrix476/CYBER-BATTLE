// Supabase Edge Function: submit-flag
// Validates JWT, sanitizes input, and delegates to the atomic submit_flag SQL RPC.
// Never exposes expected flags or service_role keys to the client.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.4';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  if (req.method !== 'POST') {
    return new Response(JSON.stringify({ status: 'error', message: 'Method not allowed' }), {
      status: 405,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  try {
    const authHeader = req.headers.get('Authorization');
    if (!authHeader) {
      return new Response(
        JSON.stringify({ status: 'unauthorized', points: 0, message: 'Authentication required.' }),
        { status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? '';
    const supabaseAnonKey = Deno.env.get('SUPABASE_ANON_KEY') ?? '';

    const supabase = createClient(supabaseUrl, supabaseAnonKey, {
      global: { headers: { Authorization: authHeader } },
      auth: { persistSession: false },
    });

    const { data: userData, error: authError } = await supabase.auth.getUser();
    if (authError || !userData.user) {
      return new Response(
        JSON.stringify({ status: 'unauthorized', points: 0, message: 'Invalid or expired session.' }),
        { status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    const body = await req.json().catch(() => null);
    const challengeId = typeof body?.challenge_id === 'string' ? body.challenge_id.trim() : '';
    const flag = typeof body?.flag === 'string' ? body.flag.trim() : '';

    if (!UUID_RE.test(challengeId)) {
      return new Response(
        JSON.stringify({ status: 'invalid', points: 0, message: 'Invalid challenge ID.' }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    if (!flag || flag.length > 256) {
      return new Response(
        JSON.stringify({ status: 'invalid', points: 0, message: 'Flag must be between 1 and 256 characters.' }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    // Call atomic, rate-limited, advisory-locked SQL RPC under caller's JWT context
    const { data, error } = await supabase.rpc('submit_flag', {
      p_challenge_id: challengeId,
      p_flag: flag,
    });

    if (error) {
      console.error('submit_flag RPC error:', error.message);
      return new Response(
        JSON.stringify({ status: 'error', points: 0, message: 'Unable to validate flag right now.' }),
        { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    const statusCode = data?.status === 'rate_limited' ? 429 : data?.status === 'unauthorized' ? 401 : 200;
    return new Response(JSON.stringify(data), {
      status: statusCode,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  } catch (err) {
    console.error('Edge function exception:', err);
    return new Response(
      JSON.stringify({ status: 'error', points: 0, message: 'Unexpected server error.' }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  }
});
