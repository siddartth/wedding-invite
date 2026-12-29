/* Wedding invite — small progressive enhancements. Plain ES2017 so it runs on older phones. */
(function () {
  'use strict';

  var dataEl = document.getElementById('invite-data');
  var data = dataEl ? JSON.parse(dataEl.textContent) : {};

  function each(selector, fn, root) {
    Array.prototype.forEach.call((root || document).querySelectorAll(selector), fn);
  }

  function getParam(name) {
    var match = new RegExp('[?&]' + name + '=([^&#]*)').exec(window.location.search);
    if (!match) return '';
    try {
      return decodeURIComponent(match[1].replace(/\+/g, ' '));
    } catch (e) {
      return match[1];
    }
  }

  // ------------------------------------------------- invite codes (?invite=family)
  var inviteCodes = getParam('invite')
    .toLowerCase()
    .split(/[\s,]+/)
    .filter(Boolean);

  each('[data-audiences]', function (el) {
    var audiences = el.getAttribute('data-audiences').split(' ');
    var match = audiences.some(function (code) {
      return inviteCodes.indexOf(code) !== -1;
    });
    if (match) el.removeAttribute('hidden');
  });

  var allLink = document.getElementById('all-calendar');
  if (allLink) {
    var sets = data.audienceCalendars || [];
    var used = inviteCodes
      .filter(function (code) {
        return sets.some(function (key) {
          return key.split('_').indexOf(code) !== -1;
        });
      })
      .filter(function (code, i, arr) {
        return arr.indexOf(code) === i;
      })
      .sort();
    var key = used.join('_');
    if (!key || sets.indexOf(key) === -1) key = used.length ? used[0] : '';
    if (key && sets.indexOf(key) !== -1) {
      allLink.setAttribute('href', allLink.getAttribute('data-base') + 'all-' + key + '.ics');
    }
    var visibleEvents = document.querySelectorAll('.event:not([hidden])').length;
    if (visibleEvents > 1) allLink.parentNode.removeAttribute('hidden');
    else allLink.parentNode.setAttribute('hidden', '');
  }

  // Keep ?invite=… when switching language.
  if (window.location.search) {
    each('[data-lang-link]', function (a) {
      a.setAttribute('href', a.getAttribute('href').split('?')[0] + window.location.search);
    });
  }

  // -------------------------------------------------------------- language pill
  // The glossy gem slides to the chosen language, then the page changes. The guest's place is kept:
  // the section (or story window) they were reading, and how far into it, is handed to the next page.
  // A section is used rather than a pixel offset because the Tamil and Telugu pages are taller than the
  // English one. Story windows are the same height in every language, so a scene comes back at about the same --p.
  var PLACE_KEY = 'invite-lang-place';

  var session = function () {
    try {
      return window.sessionStorage;
    } catch (e) {
      return null;
    }
  };

  var pageSections = function () {
    return Array.prototype.filter.call(document.querySelectorAll('main > section, main > .story-window, body > footer'), function (el) {
      return el.offsetHeight > 0;
    });
  };

  var rememberPlace = function (link) {
    var store = session();
    if (!store || window.pageYOffset < 1) return;
    var list = pageSections();
    var index = -1;
    for (var i = 0; i < list.length && list[i].getBoundingClientRect().top <= 0; i++) index = i;
    if (index < 0) return;
    var box = list[index].getBoundingClientRect();
    try {
      store.setItem(PLACE_KEY, JSON.stringify({ to: link.pathname, section: index, ratio: -box.top / box.height, at: Date.now() }));
    } catch (e) {
      // private mode or storage full: just open the new page at the top
    }
  };

  var restorePlace = function () {
    var store = session();
    var saved = null;
    if (!store) return;
    try {
      saved = JSON.parse(store.getItem(PLACE_KEY) || 'null');
      store.removeItem(PLACE_KEY);
    } catch (e) {
      return;
    }
    if (!saved || saved.to !== window.location.pathname || !(Date.now() - saved.at < 15000)) return;
    var root = document.documentElement;
    var jump = function () {
      var section = pageSections()[saved.section];
      if (!section) return window.pageYOffset;
      var ratio = Math.min(Math.max(Number(saved.ratio) || 0, 0), 1);
      var y = section.getBoundingClientRect().top + window.pageYOffset + ratio * section.offsetHeight;
      var smooth = root.style.scrollBehavior;
      root.style.scrollBehavior = 'auto';
      window.scrollTo(0, Math.round(y));
      root.style.scrollBehavior = smooth;
      return window.pageYOffset;
    };
    var placed = jump();
    // Web fonts and the portrait can still move things; follow them unless the guest has scrolled.
    var follow = function () {
      if (Math.abs(window.pageYOffset - placed) < 2) placed = jump();
    };
    if (document.readyState !== 'complete') window.addEventListener('load', follow);
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(follow);
  };
  // After the rest of this script has shown or hidden its sections (countdown, RSVP form).
  setTimeout(restorePlace, 0);

  var langNav = document.querySelector('.lang-switch');
  if (langNav) {
    var thumb = document.createElement('span');
    thumb.className = 'lang-thumb';
    thumb.setAttribute('aria-hidden', 'true');
    langNav.insertBefore(thumb, langNav.firstChild);
    var pageLink = langNav.querySelector('[aria-current="page"]');
    var reducedMotion = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
    var leaving = null;

    var markCurrent = function (link) {
      each('[data-lang-link]', function (a) {
        if (a === link) a.setAttribute('aria-current', 'page');
        else a.removeAttribute('aria-current');
      }, langNav);
    };

    var placeThumb = function () {
      var current = langNav.querySelector('[aria-current="page"]');
      if (!current || !current.offsetWidth) return;
      thumb.style.width = current.offsetWidth + 'px';
      thumb.style.transform = 'translateX(' + current.offsetLeft + 'px)';
      langNav.classList.add('has-thumb');
    };

    // Put the gem in place without sliding it (first paint, resizes, coming back to the page).
    var settleThumb = function () {
      langNav.classList.remove('is-ready');
      placeThumb();
      requestAnimationFrame(function () {
        requestAnimationFrame(function () {
          langNav.classList.add('is-ready');
        });
      });
    };

    // Until the web fonts are in, the link widths can still change: the current link keeps the gem.
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(settleThumb);
    else settleThumb();
    window.addEventListener('load', settleThumb);
    window.addEventListener('resize', settleThumb);

    langNav.addEventListener('click', function (event) {
      var link = event.target.closest ? event.target.closest('[data-lang-link]') : null;
      if (!link || event.defaultPrevented || event.button !== 0) return;
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      clearTimeout(leaving);
      leaving = null;
      if (link === pageLink) {
        event.preventDefault();
        markCurrent(pageLink);
        placeThumb();
        return;
      }
      rememberPlace(link);
      if (reducedMotion && reducedMotion.matches) return;
      event.preventDefault();
      markCurrent(link);
      placeThumb();
      leaving = setTimeout(function () {
        window.location.href = link.href;
      }, 340);
    });

    // The Back button can show this page from memory with the gem still on the language left for.
    window.addEventListener('pageshow', function (event) {
      if (!event.persisted) return;
      clearTimeout(leaving);
      leaving = null;
      markCurrent(pageLink);
      settleThumb();
    });
  }

  // -------------------------------------------------------------- story scenes
  // Each chapter is a window between the sections whose picture is fixed behind the whole page
  // (main.css). A scene's --p runs from 0, when its window's top reaches the top of the screen, to 1,
  // when the window's bottom reaches the bottom. Over the screen of scroll in the middle of the gap
  // between two windows (and any section in it) the next backdrop dissolves in over the one before,
  // which then sleeps. Backdrops further down are laid out (so their pictures load) a couple of
  // screens before they are needed. All windows are measured, then written, at most once per frame.
  var windows = Array.prototype.map
    .call(document.querySelectorAll('[data-story-window]'), function (el) {
      var scene = el.querySelector('.scene');
      var poster = scene ? parseFloat(scene.getAttribute('data-poster')) : NaN;
      return {
        el: el,
        backdrop: el.querySelector('.story-backdrop'),
        scene: scene,
        poster: poster >= 0 && poster <= 1 ? poster : 0,
        p: null,
        fade: null,
        on: null,
        near: false,
      };
    })
    .filter(function (w) {
      return w.backdrop;
    });

  if (windows.length) {
    var stillScenes = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
    var garlands = document.body.classList.contains('motif-garlands');
    var garlandMask = '';
    var storyFrame = 0;

    var clamp01 = function (v) {
      return Math.min(Math.max(v, 0), 1);
    };

    // The garlands show beside the cards only: they are masked out over the windows (neighbours as one
    // span) and fade back in across the edge of the card next to it. Written only when the layout moves.
    var maskGarlands = function (boxes, screen) {
      var top = document.body.getBoundingClientRect().top;
      var fade = Math.round(Math.min(screen * 0.15, 120));
      var spans = [];
      boxes.forEach(function (box) {
        var from = Math.round(box.top - top);
        var to = Math.round(box.bottom - top);
        var last = spans[spans.length - 1];
        if (last && from - last[1] < 2) last[1] = to;
        else spans.push([from, to]);
      });
      var stops = [];
      spans.forEach(function (span) {
        stops.push('#000 ' + (span[0] - fade) + 'px', 'transparent ' + span[0] + 'px', 'transparent ' + span[1] + 'px', '#000 ' + (span[1] + fade) + 'px');
      });
      var mask = 'linear-gradient(' + stops.join(', ') + ')';
      if (mask !== garlandMask) {
        garlandMask = mask;
        document.body.style.setProperty('--garland-mask', mask);
      }
    };

    var updateStory = function () {
      storyFrame = 0;
      var still = !!(stillScenes && stillScenes.matches);
      var screen = window.innerHeight;
      var boxes = windows.map(function (w) {
        return w.el.getBoundingClientRect();
      });
      if (garlands) maskGarlands(boxes, screen);
      var fades = boxes.map(function (box, i) {
        if (i === 0) return { fade: 1, near: true };
        var prev = boxes[i - 1];
        // Scroll from the previous scene's last frame to this one's first, and how far into it we are.
        var held = box.top - prev.bottom + screen;
        var band = Math.min(screen, held);
        var past = screen - prev.bottom;
        var start = (held - band) / 2;
        return { fade: band > 0 ? clamp01((past - start) / band) : past >= start ? 1 : 0, near: past > start - 2 * screen };
      });
      windows.forEach(function (w, i) {
        var fade = Math.round(fades[i].fade * 1000) / 1000;
        var on = fade > 0 && !(i + 1 < windows.length && fades[i + 1].fade >= 1);
        if (fades[i].near && !w.near) {
          w.near = true;
          w.backdrop.classList.add('is-near');
        }
        if (on !== w.on) {
          w.on = on;
          w.backdrop.classList.toggle('is-on', on);
          w.backdrop.classList.toggle('is-off', !on);
        }
        if (fade !== w.fade) {
          w.fade = fade;
          w.backdrop.style.opacity = String(fade);
        }
        if (!w.scene || (!on && w.p !== null)) return;
        var run = boxes[i].height - screen;
        var p = still || run < 1 ? w.poster : Math.round(clamp01(-boxes[i].top / run) * 10000) / 10000;
        if (p !== w.p) {
          w.p = p;
          w.scene.style.setProperty('--p', String(p));
        }
      });
    };

    var queueStory = function () {
      if (!storyFrame) storyFrame = requestAnimationFrame(updateStory);
    };

    updateStory();
    if (stillScenes) {
      if (stillScenes.addEventListener) stillScenes.addEventListener('change', queueStory);
      else if (stillScenes.addListener) stillScenes.addListener(queueStory);
    }
    window.addEventListener('scroll', queueStory, { passive: true });
    window.addEventListener('resize', queueStory);
    if (window.ResizeObserver) new ResizeObserver(queueStory).observe(document.body);
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(queueStory);
  }

  // ------------------------------------------------------------------ countdown
  var countdown = document.getElementById('countdown');
  if (countdown) {
    var target = Date.parse(countdown.getAttribute('data-target'));
    var grid = countdown.querySelector('.countdown-grid');
    var done = countdown.querySelector('.countdown-done');
    var nums = {};
    each('[data-unit]', function (el) {
      nums[el.getAttribute('data-unit')] = el;
    }, countdown);
    var timer = null;

    var pad = function (n) {
      return n < 10 ? '0' + n : String(n);
    };

    var tick = function () {
      var diff = target - Date.now();
      if (!(diff > 0)) {
        grid.setAttribute('hidden', '');
        done.removeAttribute('hidden');
        if (timer) clearInterval(timer);
        return;
      }
      var s = Math.floor(diff / 1000);
      nums.days.textContent = pad(Math.floor(s / 86400));
      nums.hours.textContent = pad(Math.floor((s % 86400) / 3600));
      nums.minutes.textContent = pad(Math.floor((s % 3600) / 60));
      nums.seconds.textContent = pad(s % 60);
    };

    if (!isNaN(target)) {
      tick();
      countdown.removeAttribute('hidden');
      timer = setInterval(tick, 1000);
    }
  }

  // ---------------------------------------------------------------------- music
  var audio = document.getElementById('music');
  var musicBtn = document.getElementById('music-toggle');
  if (audio && musicBtn) {
    var musicLabel = musicBtn.querySelector('.music-label');
    var setPlaying = function (playing) {
      musicBtn.setAttribute('aria-pressed', playing ? 'true' : 'false');
      musicLabel.textContent = playing ? data.music.pause : data.music.play;
    };
    musicBtn.removeAttribute('hidden');
    musicBtn.addEventListener('click', function () {
      if (audio.paused) {
        var attempt = audio.play();
        if (attempt && attempt.catch) attempt.catch(function () { setPlaying(false); });
      } else {
        audio.pause();
      }
    });
    audio.addEventListener('play', function () { setPlaying(true); });
    audio.addEventListener('pause', function () { setPlaying(false); });
    audio.addEventListener('error', function () {
      setPlaying(false);
      musicBtn.setAttribute('hidden', '');
    });
    document.addEventListener('visibilitychange', function () {
      if (document.hidden && !audio.paused) audio.pause();
    });
  }

  // ----------------------------------------------------------------------- RSVP
  var rsvp = data.rsvp;
  var form = document.getElementById('rsvp-form');
  if (!rsvp || !form) return;

  var msg = rsvp.messages;
  var closedNote = document.getElementById('rsvp-closed');
  var unavailableNote = document.getElementById('rsvp-unavailable');
  var deadlineNote = document.getElementById('rsvp-deadline');
  var success = document.getElementById('rsvp-success');
  var status = form.querySelector('.form-status');
  var submitBtn = form.querySelector('button[type="submit"]');
  var attendingBlock = form.querySelector('.if-attending');

  var isClosed = function () {
    return !!rsvp.deadline && Date.now() > Date.parse(rsvp.deadline);
  };

  var showClosed = function () {
    form.setAttribute('hidden', '');
    success.setAttribute('hidden', '');
    if (deadlineNote) deadlineNote.setAttribute('hidden', '');
    closedNote.removeAttribute('hidden');
  };

  if (isClosed()) {
    showClosed();
    return;
  }
  if (!rsvp.endpoint) {
    unavailableNote.removeAttribute('hidden');
    return;
  }
  form.removeAttribute('hidden');

  var attendingValue = function () {
    var checked = form.querySelector('input[name="attending"]:checked');
    return checked ? checked.value : '';
  };

  var syncAttending = function () {
    if (attendingBlock) {
      if (attendingValue() === 'yes') attendingBlock.removeAttribute('hidden');
      else attendingBlock.setAttribute('hidden', '');
    }
  };
  each('input[name="attending"]', function (input) {
    input.addEventListener('change', syncAttending);
  }, form);
  syncAttending();

  var fieldOf = function (el) {
    return el.closest('.field');
  };

  var setError = function (container, text) {
    var box = container.querySelector('.field-error');
    var controls = container.querySelectorAll('input, select, textarea');
    if (box) {
      box.textContent = text || '';
      if (text) box.removeAttribute('hidden');
      else box.setAttribute('hidden', '');
      if (!box.id) box.id = 'err-' + Math.random().toString(36).slice(2, 8);
    }
    Array.prototype.forEach.call(controls, function (c) {
      if (text) {
        c.setAttribute('aria-invalid', 'true');
        if (box) c.setAttribute('aria-describedby', box.id);
      } else {
        c.removeAttribute('aria-invalid');
        c.removeAttribute('aria-describedby');
      }
    });
  };

  var control = function (name) {
    return form.elements.namedItem(name);
  };

  var value = function (name) {
    var el = control(name);
    return el && typeof el.value === 'string' ? el.value.trim() : '';
  };

  var digits = function (s) {
    return s.replace(/\D/g, '').length;
  };

  var selectedEvents = function () {
    var ids = [];
    each('input[name="events"]:checked', function (input) {
      if (!input.closest('[hidden]')) ids.push(input.value);
    }, form);
    return ids;
  };

  var isAttending = function () {
    return attendingValue() === 'yes';
  };

  // One rule per field: returns the error text for its current value, or '' when it is fine.
  var rules = [];
  var rule = function (el, check) {
    if (el) rules.push({ container: fieldOf(el), check: check });
  };

  rule(control('name'), function () {
    return value('name') ? '' : msg.required_field;
  });
  rule(document.getElementById('rsvp-attending'), function () {
    return attendingValue() ? '' : msg.required_field;
  });
  var eventsBox = document.getElementById('rsvp-events');
  rule(eventsBox, function () {
    var needEvent = isAttending() && eventsBox.hasAttribute('data-required') && selectedEvents().length === 0;
    return needEvent ? msg.choose_event : '';
  });
  var dietary = control('dietary');
  rule(dietary, function () {
    return isAttending() && dietary.required && !value('dietary') ? msg.required_field : '';
  });
  var phone = control('phone');
  rule(phone, function () {
    var p = value('phone');
    if (!p) return phone.required ? msg.required_field : '';
    return !/^[0-9+()\-\s.]{6,30}$/.test(p) || digits(p) < 6 ? msg.invalid_phone : '';
  });
  var message = control('message');
  rule(message, function () {
    return message.required && !value('message') ? msg.required_field : '';
  });

  var validate = function () {
    var problems = [];
    rules.forEach(function (r) {
      var text = r.check();
      setError(r.container, text);
      if (text) problems.push(r.container);
    });
    return problems;
  };

  // Once a field is showing an error, re-check it as the guest edits so a corrected entry
  // loses its error straight away. Every flagged field is re-checked because some depend on
  // others (e.g. answering "no" to attending clears a "choose an event" error).
  var recheckFlagged = function () {
    rules.forEach(function (r) {
      if (r.container.querySelector('[aria-invalid="true"]')) setError(r.container, r.check());
    });
  };
  form.addEventListener('input', recheckFlagged);
  form.addEventListener('change', recheckFlagged);

  var setStatus = function (text, isError) {
    status.textContent = text || '';
    status.className = 'form-status' + (isError ? ' is-error' : '');
  };

  var setSending = function (sending) {
    submitBtn.disabled = sending;
    submitBtn.textContent = sending ? rsvp.labels.sending : rsvp.labels.submit;
  };

  form.addEventListener('submit', function (event) {
    event.preventDefault();
    setStatus('');
    if (isClosed()) {
      showClosed();
      return;
    }
    var problems = validate();
    if (problems.length) {
      var first = problems[0].querySelector('input, select, textarea');
      if (first) first.focus();
      return;
    }

    var attending = attendingValue() === 'yes';
    var payload = {
      name: value('name'),
      attending: attendingValue(),
      guests: attending && control('guests') ? Number(control('guests').value) : 0,
      events: attending ? selectedEvents() : [],
      phone: value('phone'),
      dietary: attending ? value('dietary') : '',
      message: value('message'),
      language: data.lang,
      invite: inviteCodes.join(','),
      page: window.location.pathname + window.location.search,
      website: value('website'),
    };

    var controller = typeof AbortController === 'function' ? new AbortController() : null;
    var timeout = setTimeout(function () {
      if (controller) controller.abort();
    }, 15000);

    setSending(true);
    // text/plain keeps this a "simple" request: Apps Script cannot answer CORS preflight requests.
    fetch(rsvp.endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(payload),
      redirect: 'follow',
      signal: controller ? controller.signal : undefined,
    })
      .then(function (res) {
        // Google itself may throttle a burst of requests; treat that like our own "busy" reply.
        if (res.status === 429 || res.status === 503) return { ok: false, error: 'busy' };
        return res.json().catch(function () {
          return { ok: false, error: 'bad_response' };
        });
      })
      .then(function (result) {
        if (result && result.ok) {
          form.setAttribute('hidden', '');
          success.removeAttribute('hidden');
          success.focus();
          return;
        }
        var code = result && result.error;
        if (code === 'busy') setStatus(msg.busy, true);
        else if (code === 'closed') showClosed();
        else setStatus(msg.error, true);
      })
      .catch(function () {
        setStatus(msg.error, true);
      })
      .then(function () {
        clearTimeout(timeout);
        setSending(false);
      });
  });

  document.getElementById('rsvp-again').addEventListener('click', function () {
    form.reset();
    syncAttending();
    setStatus('');
    success.setAttribute('hidden', '');
    form.removeAttribute('hidden');
    control('name').focus();
  });
})();
