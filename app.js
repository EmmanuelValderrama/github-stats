"use strict";
const USUARIO_INICIAL = "EmmanuelValderrama";
const API = "https://api.github.com";
const CACHE_MS = 10 * 60 * 1000;
const $ = (id) => document.getElementById(id);
let repositorios = [];
let turno = 0;

// Crea elementos sin innerHTML: los datos de GitHub se insertan solo como texto.
function el(tag, props = {}, ...hijos) {
  const nodo = Object.assign(document.createElement(tag), props);
  nodo.append(...hijos);
  return nodo;
}
const enlace = (href, texto) => el("a", { href, textContent: texto, target: "_blank", rel: "noopener" });
const fecha = (iso) => new Date(iso).toLocaleDateString("es-CO", { day: "numeric", month: "short", year: "numeric" });

async function pedir(ruta) {
  try {
    const guardado = JSON.parse(sessionStorage.getItem(ruta));
    if (guardado && Date.now() - guardado.t < CACHE_MS) return guardado.d;
  } catch {}
  const res = await fetch(API + ruta, { headers: { Accept: "application/vnd.github+json" } });
  if (!res.ok) {
    const error = new Error(`GitHub respondió con el error ${res.status}.`);
    error.status = res.status;
    if (res.status === 404) error.message = "No existe ningún usuario con ese nombre.";
    if ((res.status === 403 || res.status === 429) && res.headers.get("x-ratelimit-remaining") === "0") {
      const hora = new Date(res.headers.get("x-ratelimit-reset") * 1000).toLocaleTimeString("es-CO", { hour: "numeric", minute: "2-digit" });
      error.message = `Se alcanzó el límite de consultas de GitHub (60 por hora). Intenta después de las ${hora}.`;
    }
    throw error;
  }
  const d = await res.json();
  try { sessionStorage.setItem(ruta, JSON.stringify({ t: Date.now(), d })); } catch {}
  return d;
}

async function todosLosRepos(usuario) {
  const lista = [];
  for (let pagina = 1; pagina <= 3; pagina++) {
    const parte = await pedir(`/users/${usuario}/repos?per_page=100&sort=pushed&page=${pagina}`);
    lista.push(...parte);
    if (parte.length < 100) break;
  }
  return lista;
}

function pintarPerfil(u) {
  $("perfil").replaceChildren(
    el("img", { src: u.avatar_url, alt: `Foto de ${u.login}` }),
    el("div", {},
      el("h2", { textContent: u.name || u.login }),
      el("p", {}, enlace(u.html_url, "@" + u.login)),
      el("p", { textContent: u.bio || "" }),
      el("small", { textContent: [u.location, "En GitHub desde " + fecha(u.created_at)].filter(Boolean).join(" · ") })));
}

function pintarTotales(u, repos) {
  const propios = repos.filter((r) => !r.fork);
  const suma = (campo) => propios.reduce((n, r) => n + r[campo], 0);
  const datos = [["Repositorios públicos", u.public_repos], ["Estrellas recibidas", suma("stargazers_count")],
    ["Forks recibidos", suma("forks_count")], ["Seguidores", u.followers], ["Siguiendo", u.following]];
  $("totales").replaceChildren(...datos.map(([nombre, valor]) =>
    el("div", { className: "total" }, el("strong", { textContent: valor.toLocaleString("es-CO") }), el("span", { textContent: nombre }))));
}

function pintarLenguajes(repos) {
  const cuenta = {};
  for (const r of repos) if (!r.fork && r.language) cuenta[r.language] = (cuenta[r.language] || 0) + 1;
  let filas = Object.entries(cuenta).sort((a, b) => b[1] - a[1]);
  if (filas.length > 8) filas = [...filas.slice(0, 7), ["Otros", filas.slice(7).reduce((n, f) => n + f[1], 0)]];
  const total = filas.reduce((n, f) => n + f[1], 0);
  const max = Math.max(1, ...filas.map((f) => f[1]));
  $("lenguajes").replaceChildren(...(filas.length ? filas.map(([nombre, n]) => {
    const barra = el("div");
    barra.style.width = (n / max) * 100 + "%";
    const pct = Math.round((n / total) * 100) + " %";
    return el("li", { title: `${nombre}: ${n} de ${total} repositorios (${pct})` },
      el("span", { textContent: nombre }), el("div", { className: "barra" }, barra), el("small", { textContent: `${n} · ${pct}` }));
  }) : [el("p", { textContent: "No hay lenguajes detectados." })]));
}

function pintarRepos() {
  const orden = {
    actualizado: (a, b) => new Date(b.pushed_at) - new Date(a.pushed_at),
    estrellas: (a, b) => b.stargazers_count - a.stargazers_count,
    nombre: (a, b) => a.name.localeCompare(b.name),
  }[$("orden").value];
  $("repos").replaceChildren(...[...repositorios].sort(orden).map((r) =>
    el("li", {},
      el("strong", {}, enlace(r.html_url, r.name)),
      el("p", { textContent: r.description || "Sin descripción" }),
      el("small", { textContent: [r.language, `★ ${r.stargazers_count}`, `Forks ${r.forks_count}`, r.fork ? "es un fork" : "", fecha(r.pushed_at)].filter(Boolean).join(" · ") }))));
}

const vacio = (texto) => el("li", { textContent: texto });
const item = (url, titulo, detalle) => el("li", {}, enlace(url, titulo), el("small", { textContent: detalle }));

async function pintarCommits(repos, miTurno) {
  $("commits").replaceChildren(vacio("Cargando…"));
  const resultados = await Promise.allSettled(repos.slice(0, 5).map(async (r) =>
    (await pedir(`/repos/${r.full_name}/commits?per_page=4`)).map((c) => ({ c, repo: r.name }))));
  if (miTurno !== turno) return;
  const commits = resultados.flatMap((r) => r.value || [])
    .sort((a, b) => new Date(b.c.commit.committer.date) - new Date(a.c.commit.committer.date)).slice(0, 8);
  const fallo = resultados.find((r) => r.status === "rejected" && r.reason.status !== 409); // 409 = repositorio vacío
  $("commits").replaceChildren(...(commits.length
    ? commits.map(({ c, repo }) => item(c.html_url, c.commit.message.split("\n")[0], `${repo} · ${fecha(c.commit.committer.date)}`))
    : [vacio(fallo ? fallo.reason.message : "Sin commits recientes.")]));
}

const EVENTOS = { PushEvent: "Subió cambios", CreateEvent: "Creó una rama, etiqueta o repositorio", DeleteEvent: "Borró una rama o etiqueta",
  WatchEvent: "Dio una estrella", ForkEvent: "Hizo un fork", IssuesEvent: "Actividad en un issue", IssueCommentEvent: "Comentó un issue",
  PullRequestEvent: "Actividad en un pull request", PullRequestReviewEvent: "Revisó un pull request", ReleaseEvent: "Publicó una versión", PublicEvent: "Hizo público un repositorio" };

async function pintarEventos(usuario, miTurno) {
  $("eventos").replaceChildren(vacio("Cargando…"));
  try {
    const eventos = await pedir(`/users/${usuario}/events/public?per_page=10`);
    if (miTurno !== turno) return;
    $("eventos").replaceChildren(...(eventos.length
      ? eventos.map((e) => item("https://github.com/" + e.repo.name, `${EVENTOS[e.type] || e.type} en ${e.repo.name}`, fecha(e.created_at)))
      : [vacio("Sin actividad pública reciente.")]));
  } catch (error) {
    if (miTurno === turno) $("eventos").replaceChildren(vacio(error.message));
  }
}

async function cargar(usuario) {
  const miTurno = ++turno;
  $("contenido").hidden = true;
  if (!/^[a-z\d](?:[a-z\d-]{0,38})$/i.test(usuario)) {
    $("estado").textContent = "Escribe un nombre de usuario válido (letras, números y guiones).";
    return;
  }
  $("estado").textContent = "Cargando…";
  try {
    const u = await pedir(`/users/${usuario}`);
    const repos = await todosLosRepos(usuario);
    if (miTurno !== turno) return;
    repositorios = repos;
    pintarPerfil(u);
    pintarTotales(u, repos);
    pintarLenguajes(repos);
    pintarRepos();
    $("estado").textContent = repos.length === 300 && u.public_repos > 300 ? "Se muestran los 300 repositorios más recientes." : "";
    $("contenido").hidden = false;
    document.title = `${u.login} · Estadísticas de GitHub`;
    pintarCommits(repos, miTurno);
    pintarEventos(usuario, miTurno);
  } catch (error) {
    if (miTurno === turno) $("estado").textContent = error.message;
  }
}

$("orden").addEventListener("change", pintarRepos);
$("buscador").addEventListener("submit", (e) => {
  e.preventDefault();
  const usuario = $("usuario").value.trim().replace(/^@/, "");
  if (!usuario) return;
  history.pushState(null, "", "?u=" + encodeURIComponent(usuario));
  cargar(usuario);
});
function desdeURL() {
  const usuario = new URLSearchParams(location.search).get("u") || USUARIO_INICIAL;
  $("usuario").value = usuario;
  cargar(usuario);
}
addEventListener("popstate", desdeURL);
desdeURL();
