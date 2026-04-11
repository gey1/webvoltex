const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  try {
    const { action, query, chartId } = await req.json();

    if (action === 'search') {
      // Search ksm.dev for charts
      // ksm.dev API: https://ksm.dev/api/songs?search=query
      const searchUrl = `https://ksm.dev/api/songs?search=${encodeURIComponent(query || '')}&limit=20`;
      
      const response = await fetch(searchUrl, {
        headers: {
          'Accept': 'application/json',
          'User-Agent': 'SDVX-Web/1.0',
        },
      });

      const responseContentType = response.headers.get('content-type') || '';
      
      if (!response.ok || !responseContentType.includes('application/json')) {
        // Non-JSON or error response — API may be unavailable
        await response.text(); // consume body
        return new Response(
          JSON.stringify({ 
            success: true, 
            charts: [],
            message: 'KSM.dev API may not be available. Try importing charts manually.'
          }),
          { headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
        );
      }

      const data = await response.json();
      
      // Transform to our format
      const charts = (data.songs || data.results || data || []).map((song: any) => ({
        id: song.id?.toString() || song.slug || '',
        title: song.title || song.name || 'Unknown',
        artist: song.artist || 'Unknown',
        difficulty: song.difficulty || 'NOV',
        level: song.level || 1,
        bpm: song.bpm?.toString() || '120',
        downloadUrl: song.download_url || song.url || '',
        jacketUrl: song.jacket_url || song.cover_url || '',
      }));

      return new Response(
        JSON.stringify({ success: true, charts }),
        { headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    if (action === 'download') {
      if (!chartId) {
        return new Response(
          JSON.stringify({ success: false, error: 'chartId is required' }),
          { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
        );
      }

      // Download chart from ksm.dev
      const chartUrl = `https://ksm.dev/api/songs/${chartId}/download`;
      
      const response = await fetch(chartUrl, {
        headers: {
          'User-Agent': 'SDVX-Web/1.0',
        },
      });

      if (!response.ok) {
        return new Response(
          JSON.stringify({ success: false, error: `Failed to download chart: ${response.status}` }),
          { status: response.status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
        );
      }

      const contentType = response.headers.get('content-type') || '';

      // If it's a zip file, we need to extract the KSH
      if (contentType.includes('zip') || contentType.includes('octet-stream')) {
        const arrayBuffer = await response.arrayBuffer();
        
        // Simple zip extraction - look for .ksh files
        // For a proper implementation, use a zip library
        // For now, return the raw data and let the client handle it
        return new Response(
          JSON.stringify({ 
            success: true, 
            format: 'zip',
            data: btoa(String.fromCharCode(...new Uint8Array(arrayBuffer))),
          }),
          { headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
        );
      }

      // If it's text (KSH directly)
      const text = await response.text();
      return new Response(
        JSON.stringify({ success: true, kshContent: text }),
        { headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    return new Response(
      JSON.stringify({ success: false, error: 'Unknown action' }),
      { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );

  } catch (error) {
    console.error('KSM proxy error:', error);
    const errorMessage = error instanceof Error ? error.message : 'Unknown error';
    return new Response(
      JSON.stringify({ success: false, error: errorMessage }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  }
});
