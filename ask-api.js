/* Ask Statehouse on the public site: when the page isn't running inside Claude,
   provide the same three capabilities ask.js uses (sample, db, downloads),
   backed by the Statehouse Worker and the browser's own download. */
(function () {
  if (window.claude && window.claude.use) return;
  var meta = document.querySelector('meta[name="statehouse-ask-api"]');
  var API = meta && meta.content ? meta.content.replace(/\/+$/, '') : '';
  function err(code) { var e = new Error(code); e.code = code; return e; }

  function sample(prompt, opts) {
    opts = opts || {};
    return fetch(API + '/ask', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ prompt: prompt }), signal: opts.signal })
      .then(function (r) {
        if (!r.ok) return r.json().catch(function () { return {}; }).then(function (j) { throw err(j.error || 'upstream'); });
        var reader = r.body.getReader(), dec = new TextDecoder(), buf = '', text = '', stop = null;
        function pump() {
          return reader.read().then(function (c) {
            if (c.done) return { text: text, truncated: stop === 'max_tokens' };
            buf += dec.decode(c.value, { stream: true });
            var i;
            while ((i = buf.indexOf('\n')) >= 0) {
              var line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
              if (line.indexOf('data:') !== 0) continue;
              try {
                var ev = JSON.parse(line.slice(5));
                if (ev.type === 'content_block_delta' && ev.delta && ev.delta.type === 'text_delta') { text += ev.delta.text; if (opts.onText) opts.onText({ text: text }); }
                else if (ev.type === 'message_delta' && ev.delta) stop = ev.delta.stop_reason || stop;
                else if (ev.type === 'error') throw err('upstream');
              } catch (e) { if (e.code) throw e; }
            }
            return pump();
          });
        }
        return pump();
      });
  }
  var db = { doc: function (path) {
    var id = String(path).split('/').pop();
    return {
      set: function (v) { return fetch(API + '/reports/' + id, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(v) }).then(function (r) { if (!r.ok) throw err('save_failed'); }); },
      get: function () { return fetch(API + '/reports/' + id).then(function (r) {
        if (r.status === 404) return { exists: false, data: function () { return null; } };
        if (!r.ok) throw err('load_failed');
        return r.json().then(function (j) { return { exists: true, data: function () { return j; } }; });
      }); }
    };
  } };
  var downloads = { save: function (o) {
    var blob = new Blob([o.data], { type: 'text/html' }), a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = o.filename || 'statehouse-report.html';
    document.body.appendChild(a); a.click(); setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
    return Promise.resolve({ status: 'saved' });
  } };
  if (!API) return;
  window.claude = { use: function (name) {
    if (name === 'sample') return Promise.resolve(sample);
    if (name === 'db') return Promise.resolve(db);
    if (name === 'downloads') return Promise.resolve(downloads);
    return Promise.resolve(null);
  } };
})();
