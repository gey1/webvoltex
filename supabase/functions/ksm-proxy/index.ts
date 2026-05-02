const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

const KSM_BASE = 'https://ksm.dev';

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  try {
    const { action, query, chartId, page } = await req.json();

    if (action === 'search') {
      const pageNum = page || 1;
      let searchUrl = `${KSM_BASE}/app/songs?page=${pageNum}`;
      if (query) {
        searchUrl += `&search=${encodeURIComponent(query)}`;
      }
      
      const response = await fetch(searchUrl, {
        headers: {
          'Accept': 'application/json',
          'User-Agent': 'SDVX-Web/1.0',
        },
      });

      const contentType = response.headers.get('content-type') || '';

      if (!response.ok || !contentType.includes('application/json')) {
        await response.text();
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
      
      // Nautica returns { data: [...songs...] }
      const songs = data.data || data.songs || data.results || [];
      const charts = songs.map((song: any) => {
        // Each song has a charts[] array with difficulty info
        const chartList = song.charts || [];
        return {
          id: song.id || '',
          title: song.title || 'Unknown',
          artist: song.artist || 'Unknown',
          effector: chartList[0]?.effector || song.user?.name || '',
          difficulty: chartList.map((c: any) => ({
            id: c.id,
            difficulty: c.difficulty, // 0=NOV, 1=ADV, 2=EXH, 3=MXM/INF, 4=GRV/HVN/VVD
            level: c.level,
            effector: c.effector,
          })),
          level: chartList[0]?.level || 1,
          bpm: '',
          downloadUrl: song.cdn_download_url || '',
          jacketUrl: song.jacket_url || '',
          previewUrl: song.preview_url || '',
          uploader: song.user?.name || '',
          downloads: song.downloads || 0,
        };
      });

      const meta = data.meta || {};
      return new Response(
        JSON.stringify({ 
          success: true, 
          charts,
          pagination: {
            currentPage: meta.current_page || pageNum,
            lastPage: meta.last_page || 1,
            total: meta.total || charts.length,
            perPage: meta.per_page || 10,
          }
        }),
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

      // Fetch song details to get CDN download URL
      const songUrl = `${KSM_BASE}/app/songs/${chartId}`;
      const songResponse = await fetch(songUrl, {
        headers: { 'Accept': 'application/json', 'User-Agent': 'SDVX-Web/1.0' },
      });

      let downloadUrl = '';
      const songContentType = songResponse.headers.get('content-type') || '';
      
      if (songResponse.ok && songContentType.includes('application/json')) {
        const songData = await songResponse.json();
        const song = songData.data || songData;
        downloadUrl = song.cdn_download_url || '';
      } else {
        await songResponse.text();
        // Fall back to direct CDN pattern
        downloadUrl = `https://near.sfo2.cdn.digitaloceanspaces.com/ksm.dev/songs/${chartId}`;
      }

      if (!downloadUrl) {
        return new Response(
          JSON.stringify({ success: false, error: 'Could not find download URL' }),
          { status: 404, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
        );
      }

      const response = await fetch(downloadUrl, {
        headers: { 'User-Agent': 'SDVX-Web/1.0' },
      });

      if (!response.ok) {
        return new Response(
          JSON.stringify({ success: false, error: `Failed to download chart: ${response.status}` }),
          { status: response.status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
        );
      }

      const respContentType = response.headers.get('content-type') || '';

      if (respContentType.includes('zip') || respContentType.includes('octet-stream') || downloadUrl.endsWith('.zip')) {
        const arrayBuffer = await response.arrayBuffer();
        const bytes = new Uint8Array(arrayBuffer);
        let binary = '';
        const CHUNK = 0x8000;
        for (let i = 0; i < bytes.length; i += CHUNK) {
          binary += String.fromCharCode.apply(null, Array.from(bytes.subarray(i, i + CHUNK)));
        }
        return new Response(
          JSON.stringify({ 
            success: true, 
            format: 'zip',
            data: btoa(binary),
          }),
          { headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
        );
      }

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
