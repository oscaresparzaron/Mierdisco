'use strict';

/* ==========================================================================
   Mierdisco Experience — script.js
   Catálogo personal de cine. JavaScript vanilla, sin frameworks.
   Persistencia remota con Firebase Realtime Database.
   Selección temporal (solo pestaña) + elección aleatoria.
   ========================================================================== */

const FIREBASE_URL = 'https://mierdisco-default-rtdb.europe-west1.firebasedatabase.app';

let peliculas = [];
let estadosGuardados = {};
let seleccionTemporal = []; // IDs — solo vive mientras la pestaña esté abierta

/* --------------------------------------------------------------------------
   Referencias al DOM
   -------------------------------------------------------------------------- */

const buscador = document.getElementById('buscador');
const filtroDecada = document.getElementById('filtro-decada');
const filtroGenero = document.getElementById('filtro-genero');
const filtroEstado = document.getElementById('filtro-estado');
const filtroOrden = document.getElementById('filtro-orden');
const filtroDuracion = document.getElementById('filtro-duracion');
const btnLimpiar = document.getElementById('limpiar-filtros');
const btnRandomFiltros = document.getElementById('btn-random-filtros');
const contador = document.getElementById('contador');
const mensajeEstado = document.getElementById('mensaje-estado');
const grid = document.getElementById('catalogo-grid');

const temporalFab = document.getElementById('temporal-fab');
const temporalCount = document.getElementById('temporal-count');
const temporalModal = document.getElementById('temporal-modal');
const temporalList = document.getElementById('temporal-list');
const randomModal = document.getElementById('random-modal');
const randomContent = document.getElementById('random-content');
const temporalInput = document.getElementById('temporal-input');
const temporalAddBtn = document.getElementById('temporal-add-btn');

const btnLogin = document.getElementById('btn-login');
const btnLogout = document.getElementById('btn-logout');
const authEstado = document.getElementById('auth-estado');
const loginModal = document.getElementById('login-modal');
const loginForm = document.getElementById('login-form');
const loginUsuario = document.getElementById('login-usuario');
const loginPassword = document.getElementById('login-password');
const loginError = document.getElementById('login-error');

/* --------------------------------------------------------------------------
   Autenticación (solo admin puede cambiar Vista / No vista)
   -------------------------------------------------------------------------- */

const AUTH_STORAGE_KEY = 'mierdisco_admin';
// SHA-256 de "mierdisco:<usuario>:<contraseña>" — la contraseña no aparece en claro.
const ADMIN_HASH = 'e1cbfff3251c9bb4e6fc0c54006a570abd4e463fdbd81eab7169d301faac742d';

let esAdmin = false;

function leerSesion() {
  try {
    return localStorage.getItem(AUTH_STORAGE_KEY) === ADMIN_HASH;
  } catch (e) {
    return false;
  }
}

function guardarSesion(activa) {
  try {
    if (activa) localStorage.setItem(AUTH_STORAGE_KEY, ADMIN_HASH);
    else localStorage.removeItem(AUTH_STORAGE_KEY);
  } catch (e) {
    /* almacenamiento no disponible: la sesión dura solo mientras la pestaña esté abierta */
  }
}

async function sha256(texto) {
  const datos = new TextEncoder().encode(texto);
  const buffer = await crypto.subtle.digest('SHA-256', datos);
  return Array.from(new Uint8Array(buffer))
    .map(b => b.toString(16).padStart(2, '0'))
    .join('');
}

async function credencialesValidas(usuario, password) {
  if (!window.crypto || !crypto.subtle) return false;
  const hash = await sha256(`mierdisco:${usuario.trim()}:${password}`);
  return hash === ADMIN_HASH;
}

function actualizarUIAuth() {
  btnLogin.hidden = esAdmin;
  btnLogout.hidden = !esAdmin;
  authEstado.hidden = !esAdmin;
}

function mostrarErrorLogin(mensaje) {
  loginError.textContent = mensaje;
  loginError.hidden = false;
}

function abrirLogin() {
  loginForm.reset();
  loginError.hidden = true;
  loginModal.showModal();
  loginUsuario.focus();
}

async function enviarLogin(e) {
  e.preventDefault();
  loginError.hidden = true;

  if (!window.crypto || !crypto.subtle) {
    mostrarErrorLogin('Este navegador no permite iniciar sesión en esta página (se necesita HTTPS o localhost).');
    return;
  }

  const ok = await credencialesValidas(loginUsuario.value, loginPassword.value);
  if (!ok) {
    mostrarErrorLogin('Usuario o contraseña incorrectos.');
    loginPassword.value = '';
    loginPassword.focus();
    return;
  }

  esAdmin = true;
  guardarSesion(true);
  loginModal.close();
  actualizarUIAuth();
  applyFilters();
}

function cerrarSesion() {
  esAdmin = false;
  guardarSesion(false);
  actualizarUIAuth();
  applyFilters();
}

/* --------------------------------------------------------------------------
   Utilidades
   -------------------------------------------------------------------------- */

function normalizarTexto(valor) {
  return String(valor == null ? '' : valor)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

function normalizarGenero(genero) {
  const s = String(genero == null ? '' : genero).trim();
  if (!s) return '';
  if (s.toLowerCase() === 'guerra') return 'Bélico';
  return s;
}

function escapeAttr(str) {
  if (window.CSS && typeof CSS.escape === 'function') return CSS.escape(str);
  return String(str).replace(/["\\]/g, '\\$&');
}

function hashString(str) {
  let h = 5381;
  for (let i = 0; i < str.length; i++) {
    h = ((h << 5) + h + str.charCodeAt(i)) | 0;
  }
  return (h >>> 0).toString(36);
}

function computeMovieId(pelicula) {
  const raw = `${pelicula.titulo_es}||${pelicula.año}||${pelicula.director || ''}`;
  return 'p' + hashString(raw);
}

/* --------------------------------------------------------------------------
   Persistencia en Firebase (solo para "vista" / "no vista")
   -------------------------------------------------------------------------- */

async function cargarEstadosGuardados() {
  try {
    const r = await fetch(`${FIREBASE_URL}/estado.json`);
    if (!r.ok) throw new Error('HTTP ' + r.status);
    estadosGuardados = (await r.json()) || {};
    console.info(`Estados cargados de Firebase: ${Object.keys(estadosGuardados).length}`);
  } catch (e) {
    console.warn('No se pudieron cargar los estados:', e);
    estadosGuardados = {};
  }
}

function migrarEstadosAntiguos(datos) {
  let cambios = 0;
  datos.forEach(pelicula => {
    const oldKey = `${pelicula.titulo_es}||${pelicula.año}||${pelicula.director || ''}`;
    const newKey = computeMovieId(pelicula);
    if (oldKey !== newKey && Object.prototype.hasOwnProperty.call(estadosGuardados, oldKey)) {
      estadosGuardados[newKey] = estadosGuardados[oldKey];
      delete estadosGuardados[oldKey];
      cambios++;
    }
  });
  if (cambios > 0) console.info(`Migrados ${cambios} estados al nuevo formato de ID.`);
  return cambios > 0;
}

let guardadoEnCurso = null;
let guardadoPendiente = false;

async function guardarEstados() {
  if (guardadoEnCurso) {
    guardadoPendiente = true;
    return guardadoEnCurso;
  }
  guardadoEnCurso = (async () => {
    try {
      const r = await fetch(`${FIREBASE_URL}/estado.json`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(estadosGuardados)
      });
      if (!r.ok) {
        const texto = await r.text();
        console.error('Firebase rechazó el guardado:', r.status, texto);
      } else {
        console.info(`Guardado OK: ${Object.keys(estadosGuardados).length} entradas.`);
      }
    } catch (e) {
      console.warn('No se pudieron guardar los estados:', e);
    }
  })();
  await guardadoEnCurso;
  guardadoEnCurso = null;
  if (guardadoPendiente) {
    guardadoPendiente = false;
    await guardarEstados();
  }
}

/* --------------------------------------------------------------------------
   Carga de datos
   -------------------------------------------------------------------------- */

async function cargarPeliculas() {
  try {
    const respuesta = await fetch('peliculas.json');
    if (!respuesta.ok) throw new Error(`Error HTTP ${respuesta.status}`);
    const datos = await respuesta.json();
    if (!Array.isArray(datos)) throw new Error('El JSON no contiene un array de películas.');

    await cargarEstadosGuardados();

    if (migrarEstadosAntiguos(datos)) {
      await guardarEstados();
    }

    peliculas = datos.map((p, i) => prepararPelicula(p, i));

    const ids = peliculas.map(p => p._id);
    const duplicados = ids.filter((id, i) => ids.indexOf(id) !== i);
    if (duplicados.length) {
      console.warn('⚠️ IDs duplicados detectados:', [...new Set(duplicados)]);
    }

    inicializarFiltros();
    applyFilters();
    actualizarFabTemporal();
  } catch (error) {
    console.error('Error al cargar peliculas.json:', error);
    mensajeEstado.hidden = false;
    mensajeEstado.textContent =
      'No se pudo cargar el catálogo de películas. Comprueba que peliculas.json existe y es válido.';
    contador.textContent = 'Error al cargar';
    grid.replaceChildren();
  }
}

function prepararPelicula(pelicula, index) {
  const copia = { ...pelicula };
  copia._id = computeMovieId(pelicula);
  copia._index = index;

  const generos = Array.isArray(pelicula.generos) ? pelicula.generos : [];
  copia._generos = [...new Set(generos.map(normalizarGenero).filter(Boolean))];

  copia._vista = Object.prototype.hasOwnProperty.call(estadosGuardados, copia._id)
    ? Boolean(estadosGuardados[copia._id])
    : Boolean(pelicula.vista);

  return copia;
}

/* --------------------------------------------------------------------------
   Filtros dinámicos
   -------------------------------------------------------------------------- */

function inicializarFiltros() {
  const decadas = [
    ...new Set(
      peliculas
        .map(p => {
          if (p.decada != null && p.decada !== '') return Number(p.decada);
          if (p.año != null) return Math.floor(Number(p.año) / 10) * 10;
          return null;
        })
        .filter(d => d != null && !Number.isNaN(d))
    )
  ].sort((a, b) => a - b);

  filtroDecada.replaceChildren();
  const optTodas = document.createElement('option');
  optTodas.value = 'todas';
  optTodas.textContent = 'Todas';
  filtroDecada.appendChild(optTodas);

  decadas.forEach(d => {
    const opt = document.createElement('option');
    opt.value = String(d);
    opt.textContent = `${d}s`;
    filtroDecada.appendChild(opt);
  });

  const generos = [
    ...new Set(peliculas.flatMap(p => p._generos))
  ].sort((a, b) => a.localeCompare(b, 'es', { sensitivity: 'base' }));

  filtroGenero.replaceChildren();
  const optTodos = document.createElement('option');
  optTodos.value = 'todos';
  optTodos.textContent = 'Todos';
  filtroGenero.appendChild(optTodos);

  generos.forEach(g => {
    const opt = document.createElement('option');
    opt.value = g;
    opt.textContent = g;
    filtroGenero.appendChild(opt);
  });
}

/* --------------------------------------------------------------------------
   Filtrado (compartido entre render y "al azar")
   -------------------------------------------------------------------------- */

function peliculasFiltradas() {
  const q = normalizarTexto(buscador.value);
  const decadaSeleccionada = filtroDecada.value;
  const generoSeleccionado = filtroGenero.value;
  const estadoSeleccionado = filtroEstado.value;
  const duracionSeleccionada = filtroDuracion ? filtroDuracion.value : 'todas';

  return peliculas.filter(pelicula => {
    if (decadaSeleccionada !== 'todas') {
      const decadaPelicula =
        pelicula.decada != null && pelicula.decada !== ''
          ? Number(pelicula.decada)
          : Math.floor(Number(pelicula.año) / 10) * 10;
      if (String(decadaPelicula) !== decadaSeleccionada) return false;
    }

    if (generoSeleccionado !== 'todos') {
      if (!pelicula._generos.includes(generoSeleccionado)) return false;
    }

    if (estadoSeleccionado === 'vistas' && !pelicula._vista) return false;
    if (estadoSeleccionado === 'no-vistas' && pelicula._vista) return false;

    if (duracionSeleccionada === 'menos-2h') {
      const d = Number(pelicula.duracion);
      if (!(d > 0 && d <= 120)) return false;
    }
    if (duracionSeleccionada === 'mas-2h') {
      const d = Number(pelicula.duracion);
      if (!(d > 120)) return false;
    }

    if (q) {
      const campos = [
        pelicula.titulo_es,
        pelicula.titulo_original,
        pelicula.director,
        Array.isArray(pelicula.pais) ? pelicula.pais.join(' ') : '',
        pelicula._generos.join(' ')
      ]
        .map(normalizarTexto)
        .join(' ');
      if (!campos.includes(q)) return false;
    }

    return true;
  });
}

/* --------------------------------------------------------------------------
   Aplicar filtros + ordenación + render
   -------------------------------------------------------------------------- */

function applyFilters() {
  const ordenSeleccionado = filtroOrden.value;
  const lista = peliculasFiltradas();

  lista.sort((a, b) => {
    switch (ordenSeleccionado) {
      case 'titulo-az':
        return a.titulo_es.localeCompare(b.titulo_es, 'es', { sensitivity: 'base' });
      case 'titulo-za':
        return b.titulo_es.localeCompare(a.titulo_es, 'es', { sensitivity: 'base' });
      case 'anio-asc':
        return (Number(a.año) || 0) - (Number(b.año) || 0);
      case 'anio-desc':
        return (Number(b.año) || 0) - (Number(a.año) || 0);
      case 'duracion-asc':
        return (Number(a.duracion) || 0) - (Number(b.duracion) || 0);
      case 'duracion-desc':
        return (Number(b.duracion) || 0) - (Number(a.duracion) || 0);
      case 'json-asc':
        return a._index - b._index;
      case 'json-desc':
        return b._index - a._index;
      default:
        return 0;
    }
  });

  renderizarPeliculas(lista);
  actualizarContador(lista.length, peliculas.length);
  actualizarMensajeEstado(lista.length);
}

/* --------------------------------------------------------------------------
   Render de tarjetas
   -------------------------------------------------------------------------- */

function renderizarPeliculas(lista) {
  const fragmento = document.createDocumentFragment();
  lista.forEach(pelicula => {
    fragmento.appendChild(crearTarjeta(pelicula));
  });
  grid.replaceChildren(fragmento);
}

function crearTarjeta(pelicula) {
  const card = document.createElement('article');
  card.className = 'movie-card';
  card.dataset.id = pelicula._id;

  const urlCaratula = String(pelicula.caratula || '').trim();
  if (urlCaratula) {
    const img = document.createElement('img');
    img.className = 'movie-card__cover';
    img.src = urlCaratula;
    img.alt = `Carátula de ${pelicula.titulo_es}`;
    img.loading = 'lazy';
    img.addEventListener('error', () => img.remove(), { once: true });
    card.appendChild(img);
  }

  const contenido = document.createElement('div');
  contenido.className = 'movie-card__content';

  const titulo = document.createElement('h3');
  titulo.className = 'movie-card__title';
  titulo.textContent = pelicula.titulo_es;
  contenido.appendChild(titulo);

  const tituloOriginal = String(pelicula.titulo_original || '').trim();
  if (tituloOriginal && tituloOriginal !== pelicula.titulo_es) {
    const pOriginal = document.createElement('p');
    pOriginal.className = 'movie-card__original-title';
    pOriginal.textContent = tituloOriginal;
    contenido.appendChild(pOriginal);
  }

  const metadatos = document.createElement('div');
  metadatos.className = 'movie-card__meta';

  const partes = [];
  if (pelicula.año) partes.push(String(pelicula.año));
  if (pelicula.duracion) partes.push(`${pelicula.duracion} min`);
  if (pelicula.director) partes.push(pelicula.director);
  if (Array.isArray(pelicula.pais) && pelicula.pais.length) {
    partes.push(pelicula.pais.join(', '));
  }

  partes.forEach(texto => {
    const span = document.createElement('span');
    span.textContent = texto;
    metadatos.appendChild(span);
  });
  contenido.appendChild(metadatos);

  if (pelicula._generos.length) {
    const contenedorGeneros = document.createElement('div');
    contenedorGeneros.className = 'movie-card__genres';
    pelicula._generos.forEach(genero => {
      const pill = document.createElement('span');
      pill.className = 'movie-card__genre';
      pill.textContent = genero;
      contenedorGeneros.appendChild(pill);
    });
    contenido.appendChild(contenedorGeneros);
  }

  // ─── Acciones: Vista + Añadir a watchlist ───
  const acciones = document.createElement('div');
  acciones.className = 'movie-card__actions';

  const botonVista = document.createElement('button');
  botonVista.type = 'button';
  botonVista.className = 'movie-card__status';
  botonVista.dataset.action = 'toggle-vista';
  actualizarBotonEstado(botonVista, pelicula);
  if (esAdmin) {
    botonVista.addEventListener('click', () => toggleVista(pelicula, botonVista));
  } else {
    botonVista.disabled = true;
    botonVista.classList.add('movie-card__status--readonly');
    botonVista.title = 'Solo el administrador puede cambiar este estado';
  }
  acciones.appendChild(botonVista);

  const botonAdd = document.createElement('button');
  botonAdd.type = 'button';
  botonAdd.className = 'movie-card__add';
  botonAdd.dataset.action = 'toggle-temporal';
  actualizarBotonTemporal(botonAdd, pelicula);
  botonAdd.addEventListener('click', () => toggleTemporal(pelicula, botonAdd));
  acciones.appendChild(botonAdd);

  contenido.appendChild(acciones);

  // ─── Toggle de sinopsis + sinopsis (debajo de las acciones) ───
  if (pelicula.sinopsis) {
    const toggleSin = document.createElement('button');
    toggleSin.type = 'button';
    toggleSin.className = 'movie-card__toggle-synopsis';
    toggleSin.textContent = 'Sinopsis';
    toggleSin.setAttribute('aria-expanded', 'false');
    toggleSin.setAttribute('aria-controls', `syn-${pelicula._id}`);
    contenido.appendChild(toggleSin);

    const sinopsis = document.createElement('p');
    sinopsis.className = 'movie-card__synopsis';
    sinopsis.id = `syn-${pelicula._id}`;
    sinopsis.textContent = pelicula.sinopsis;
    sinopsis.hidden = true;
    contenido.appendChild(sinopsis);

    toggleSin.addEventListener('click', () => {
      const abrir = sinopsis.hidden;
      sinopsis.hidden = !abrir;
      toggleSin.setAttribute('aria-expanded', abrir ? 'true' : 'false');
    });
  }

  card.appendChild(contenido);
  return card;
}

function actualizarBotonEstado(boton, pelicula) {
  if (pelicula._vista) {
    boton.classList.add('movie-card__status--watched');
    boton.classList.remove('movie-card__status--unwatched');
    boton.textContent = 'Vista';
    boton.setAttribute('aria-pressed', 'true');
    boton.setAttribute('aria-label', esAdmin ? `Marcar ${pelicula.titulo_es} como no vista` : `${pelicula.titulo_es}: vista`);
  } else {
    boton.classList.add('movie-card__status--unwatched');
    boton.classList.remove('movie-card__status--watched');
    boton.textContent = 'No vista';
    boton.setAttribute('aria-pressed', 'false');
    boton.setAttribute('aria-label', esAdmin ? `Marcar ${pelicula.titulo_es} como vista` : `${pelicula.titulo_es}: no vista`);
  }
}

/* --------------------------------------------------------------------------
   Cambio de estado Vista / No vista
   -------------------------------------------------------------------------- */

async function toggleVista(pelicula, boton) {
  if (!esAdmin) return;
  pelicula._vista = !pelicula._vista;
  estadosGuardados[pelicula._id] = pelicula._vista;
  console.info(`Toggle: "${pelicula.titulo_es}" (id=${pelicula._id}) → ${pelicula._vista}`);
  await guardarEstados();
  actualizarBotonEstado(boton, pelicula);

  const estadoFiltro = filtroEstado.value;
  if (estadoFiltro === 'vistas' || estadoFiltro === 'no-vistas') {
    applyFilters();
    const selector = `[data-id="${escapeAttr(pelicula._id)}"]`;
    const tarjeta = grid.querySelector(selector);
    if (tarjeta) {
      const nuevoBoton = tarjeta.querySelector('[data-action="toggle-vista"]');
      if (nuevoBoton) nuevoBoton.focus();
    }
  }
}

/* --------------------------------------------------------------------------
   Selección temporal (solo en memoria — se pierde al cerrar la pestaña)
   -------------------------------------------------------------------------- */

function toggleTemporal(pelicula, boton) {
  const idx = seleccionTemporal.indexOf(pelicula._id);
  if (idx >= 0) {
    seleccionTemporal.splice(idx, 1);
  } else {
    seleccionTemporal.push(pelicula._id);
  }
  actualizarBotonTemporal(boton, pelicula);
  actualizarFabTemporal();
  if (temporalModal.open) renderizarTemporal();
}

function agregarExtraTemporal() {
  if (!temporalInput) return;
  const titulo = temporalInput.value.trim();
  if (!titulo) return;

  const id = `custom:${titulo}`;
  if (!seleccionTemporal.includes(id)) {
    seleccionTemporal.push(id);
  }

  temporalInput.value = '';
  temporalInput.focus();
  actualizarFabTemporal();
  renderizarTemporal();
}

function actualizarBotonTemporal(boton, pelicula) {
  const enLista = seleccionTemporal.includes(pelicula._id);
  boton.textContent = enLista ? '✓' : '＋';
  boton.classList.toggle('movie-card__add--active', enLista);
  boton.setAttribute('aria-pressed', enLista ? 'true' : 'false');
  boton.setAttribute('aria-label', enLista
    ? `Quitar ${pelicula.titulo_es} de la selección temporal`
    : `Añadir ${pelicula.titulo_es} a la selección temporal`);
}

function actualizarFabTemporal() {
  if (!temporalFab) return;
  temporalCount.textContent = seleccionTemporal.length;
  temporalFab.hidden = seleccionTemporal.length === 0;
}

function renderizarTemporal() {
  temporalList.replaceChildren();

  if (seleccionTemporal.length === 0) {
    const vacio = document.createElement('p');
    vacio.className = 'temporal-empty';
    vacio.textContent = 'No has añadido ninguna película todavía.';
    temporalList.appendChild(vacio);
    return;
  }

  seleccionTemporal.forEach(id => {
    const esExtra = id.startsWith('custom:');
    const p = esExtra ? null : peliculas.find(x => x._id === id);
    if (!esExtra && !p) return;

    const item = document.createElement('div');
    item.className = 'temporal-item' + (esExtra ? ' temporal-item--custom' : '');

    const header = document.createElement('div');
    header.className = 'temporal-item__header';

    const titulo = document.createElement('span');
    titulo.className = 'temporal-item__title';

    if (esExtra) {
      titulo.textContent = id.slice(7);
      const badge = document.createElement('span');
      badge.className = 'temporal-item__badge';
      badge.textContent = 'externo';
      titulo.appendChild(badge);
    } else {
      titulo.textContent = p.titulo_es;
    }
    header.appendChild(titulo);

    const quitar = document.createElement('button');
    quitar.type = 'button';
    quitar.className = 'temporal-item__remove';
    quitar.setAttribute('aria-label', `Quitar ${esExtra ? id.slice(7) : p.titulo_es}`);
    quitar.textContent = '✕';
    quitar.addEventListener('click', () => {
      seleccionTemporal = seleccionTemporal.filter(x => x !== id);
      actualizarFabTemporal();
      renderizarTemporal();
      if (!esExtra) {
        const card = grid.querySelector(`[data-id="${escapeAttr(id)}"]`);
        if (card) {
          const b = card.querySelector('[data-action="toggle-temporal"]');
          if (b) actualizarBotonTemporal(b, p);
        }
      }
    });
    header.appendChild(quitar);
    item.appendChild(header);

    if (!esExtra) {
      const tituloOriginal = String(p.titulo_original || '').trim();
      if (tituloOriginal && tituloOriginal !== p.titulo_es) {
        const orig = document.createElement('p');
        orig.className = 'temporal-item__original';
        orig.textContent = tituloOriginal;
        item.appendChild(orig);
      }

      const meta = document.createElement('div');
      meta.className = 'temporal-item__meta';
      const partes = [];
      if (p.año) partes.push(String(p.año));
      if (p.duracion) partes.push(`${p.duracion} min`);
      if (p.director) partes.push(p.director);
      if (Array.isArray(p.pais) && p.pais.length) partes.push(p.pais.join(', '));
      partes.forEach(t => {
        const s = document.createElement('span');
        s.textContent = t;
        meta.appendChild(s);
      });
      if (partes.length) item.appendChild(meta);

      if (p._generos.length) {
        const generos = document.createElement('div');
        generos.className = 'temporal-item__genres';
        p._generos.forEach(g => {
          const pill = document.createElement('span');
          pill.className = 'temporal-item__genre';
          pill.textContent = g;
          generos.appendChild(pill);
        });
        item.appendChild(generos);
      }

      if (p.sinopsis) {
        const sin = document.createElement('p');
        sin.className = 'temporal-item__synopsis';
        sin.textContent = p.sinopsis;
        item.appendChild(sin);
      }
    }

    temporalList.appendChild(item);
  });
}

/* --------------------------------------------------------------------------
   Random
   -------------------------------------------------------------------------- */

function elegirAlAzar(lista) {
  if (!lista.length) return null;
  return lista[Math.floor(Math.random() * lista.length)];
}

function mostrarRandom(pelicula) {
  randomContent.replaceChildren();

  const titulo = document.createElement('h3');
  titulo.className = 'random-content__title';
  titulo.textContent = pelicula.titulo_es;
  randomContent.appendChild(titulo);

  if (pelicula.titulo_original && pelicula.titulo_original !== pelicula.titulo_es) {
    const orig = document.createElement('p');
    orig.className = 'random-content__original';
    orig.textContent = pelicula.titulo_original;
    randomContent.appendChild(orig);
  }

  const meta = document.createElement('p');
  meta.className = 'random-content__meta';
  const partes = [];
  if (pelicula.año) partes.push(pelicula.año);
  if (pelicula.duracion) partes.push(`${pelicula.duracion} min`);
  if (pelicula.director) partes.push(pelicula.director);
  if (partes.length) meta.textContent = partes.join(' · ');
  if (partes.length) randomContent.appendChild(meta);

  if (pelicula.sinopsis) {
    const sin = document.createElement('p');
    sin.className = 'random-content__synopsis';
    sin.textContent = pelicula.sinopsis;
    randomContent.appendChild(sin);
  }

  randomModal.showModal();
}

function randomDesdeFiltros() {
  const lista = peliculasFiltradas();
  if (!lista.length) {
    alert('No hay películas que coincidan con los filtros actuales.');
    return;
  }
  mostrarRandom(elegirAlAzar(lista));
}

function randomDesdeSeleccion() {
  const lista = seleccionTemporal
    .map(id => {
      if (id.startsWith('custom:')) {
        return { titulo_es: id.slice(7), _extra: true };
      }
      return peliculas.find(p => p._id === id);
    })
    .filter(Boolean);

  if (!lista.length) {
    alert('Añade alguna película a la selección temporal primero.');
    return;
  }
  mostrarRandom(elegirAlAzar(lista));
}

/* --------------------------------------------------------------------------
   Contador y mensajes de estado
   -------------------------------------------------------------------------- */

function actualizarContador(visibles, total) {
  contador.textContent = `Mostrando ${visibles} de ${total} películas`;
}

function actualizarMensajeEstado(numeroResultados) {
  if (numeroResultados === 0) {
    mensajeEstado.hidden = false;
    mensajeEstado.textContent =
      peliculas.length === 0
        ? 'El catálogo está vacío.'
        : 'No hay películas que coincidan con los filtros seleccionados.';
  } else {
    mensajeEstado.hidden = true;
    mensajeEstado.textContent = '';
  }
}

/* --------------------------------------------------------------------------
   Limpiar filtros
   -------------------------------------------------------------------------- */

function limpiarFiltros() {
  buscador.value = '';
  filtroDecada.value = 'todas';
  filtroGenero.value = 'todos';
  filtroEstado.value = 'todas';
  if (filtroDuracion) filtroDuracion.value = 'todas';
  filtroOrden.value = 'json-desc';
  applyFilters();
  buscador.focus();
}

/* --------------------------------------------------------------------------
   Eventos e inicialización
   -------------------------------------------------------------------------- */

buscador.addEventListener('input', applyFilters);
filtroDecada.addEventListener('change', applyFilters);
filtroGenero.addEventListener('change', applyFilters);
filtroEstado.addEventListener('change', applyFilters);
filtroOrden.addEventListener('change', applyFilters);
if (filtroDuracion) filtroDuracion.addEventListener('change', applyFilters);
btnLimpiar.addEventListener('click', limpiarFiltros);
if (btnRandomFiltros) btnRandomFiltros.addEventListener('click', randomDesdeFiltros);

// Login / logout
btnLogin.addEventListener('click', abrirLogin);
btnLogout.addEventListener('click', cerrarSesion);
loginForm.addEventListener('submit', enviarLogin);

// FAB: abrir modal de selección temporal
if (temporalFab) {
  temporalFab.addEventListener('click', () => {
    renderizarTemporal();
    temporalModal.showModal();
  });
}

// Input para añadir títulos externos
if (temporalAddBtn) {
  temporalAddBtn.addEventListener('click', agregarExtraTemporal);
}
if (temporalInput) {
  temporalInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      agregarExtraTemporal();
    }
  });
}

// Botones dentro de los modales (delegación simple)
document.addEventListener('click', (e) => {
  const accion = e.target.closest('[data-action]');
  if (!accion) return;
  const a = accion.dataset.action;

  if (a === 'close-modal' && temporalModal) temporalModal.close();
  if (a === 'clear-temporal') {
    seleccionTemporal = [];
    actualizarFabTemporal();
    renderizarTemporal();
    grid.querySelectorAll('[data-action="toggle-temporal"]').forEach(b => {
      const id = b.closest('.movie-card')?.dataset.id;
      const p = peliculas.find(x => x._id === id);
      if (p) actualizarBotonTemporal(b, p);
    });
  }
  if (a === 'random-temporal') randomDesdeSeleccion();
  if (a === 'close-random' && randomModal) randomModal.close();
  if (a === 'close-login' && loginModal) loginModal.close();
});

// Cerrar modales al hacer click en el backdrop
[temporalModal, randomModal, loginModal].forEach(m => {
  if (!m) return;
  m.addEventListener('click', (e) => {
    if (e.target === m) m.close();
  });
});

esAdmin = leerSesion();
actualizarUIAuth();
cargarPeliculas();