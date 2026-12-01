// ============================================
// STAGE TELECOM CRM - MULTIUSUÁRIO (Google Sheets)
// ============================================

const STAGE_VIEW_CACHE_KEY = 'stage_view_cache_v6';
let DB;
try {
    let dbRaw = localStorage.getItem(STAGE_VIEW_CACHE_KEY);
    // Migração única do cache visual antigo. Depois disso stage_db deixa de ser usado.
    if (!dbRaw) {
        const legado = localStorage.getItem('stage_db');
        if (legado) {
            dbRaw = legado;
            localStorage.setItem(STAGE_VIEW_CACHE_KEY, legado);
            localStorage.removeItem('stage_db');
        }
    }
    DB = dbRaw ? JSON.parse(dbRaw) : null;
} catch (e) {
    console.warn('Cache visual corrompido. Resetando...', e);
    localStorage.removeItem(STAGE_VIEW_CACHE_KEY);
    DB = null;
}

if (!DB) {
    DB = {
        usuarios: [
            { id: 1, usuario: "admin", senha: "", nome: "Master Admin", email: "admin@stagetelecom.com.br", tipo: "admin", ativo: true, deletedAt: null, equipe: "Gestão", categoria: "admin" }
        ],
        clientes: [],
        config: { metaDiaria: 10, metaMensal: 50 },
        statusFlags: [
            { id: 1, nome: "Pendente", cor: "#ffa502" },
            { id: 2, nome: "Aprovado", cor: "#2ed573" },
            { id: 3, nome: "Cancelado", cor: "#ff4757" }
        ],
        ativacoes: [],
        metas: { 
            diariaVendas: 10, quinzenalVendas: 75, mensalVendas: 150, 
            diariaEmpresa: 10, quinzenalEmpresa: 75, mensalEmpresa: 150, 
            produtos: [], 
            instalacoes: [],
            produtosEmpresa: [],
            instalacoesEmpresa: []
        },
        promocoes: [],
        notificacoes: [],
        produtos: [
            { id: 1, nome: "Básico" },
            { id: 2, nome: "Empresarial" },
            { id: 3, nome: "Premium" },
            { id: 4, nome: "Ultra" }
        ],
        opcoesVenda: {
            velocidades: ["10MB", "50MB", "100MB", "300MB"],
            formasPagamento: ["Boleto", "Cartão", "PIX"],
            valores: ["79.90", "99.90", "149.90", "199.90"]
        }
    };
}

// ===== NORMALIZAÇÃO SEGURA DO CACHE LOCAL =====
// O Google Sheets continua sendo a fonte de verdade. Esta normalização apenas
// impede que caches de versões antigas/corrompidas quebrem o CRM em um navegador.
DB.usuarios = Array.isArray(DB.usuarios) ? DB.usuarios : [];
DB.clientes = Array.isArray(DB.clientes) ? DB.clientes : [];
DB.promocoes = Array.isArray(DB.promocoes) ? DB.promocoes : [];
DB.notificacoes = Array.isArray(DB.notificacoes) ? DB.notificacoes : [];
DB.ativacoes = Array.isArray(DB.ativacoes) ? DB.ativacoes : [];
DB.statusFlags = Array.isArray(DB.statusFlags) ? DB.statusFlags : [];
DB.metas = DB.metas && typeof DB.metas === 'object' ? DB.metas : { diariaVendas: 10, quinzenalVendas: 75, mensalVendas: 150, produtos: [], instalacoes: [] };
DB.metas.produtos = Array.isArray(DB.metas.produtos) ? DB.metas.produtos : [];
DB.metas.instalacoes = Array.isArray(DB.metas.instalacoes) ? DB.metas.instalacoes : [];
DB.metas.produtosEmpresa = Array.isArray(DB.metas.produtosEmpresa) ? DB.metas.produtosEmpresa : [];
DB.metas.instalacoesEmpresa = Array.isArray(DB.metas.instalacoesEmpresa) ? DB.metas.instalacoesEmpresa : [];
DB.produtos = Array.isArray(DB.produtos) ? DB.produtos : [{ id: 1, nome: "Básico" }, { id: 2, nome: "Empresarial" }, { id: 3, nome: "Premium" }, { id: 4, nome: "Ultra" }];
DB.opcoesVenda = DB.opcoesVenda && typeof DB.opcoesVenda === 'object' ? DB.opcoesVenda : { velocidades: [], formasPagamento: [], valores: [] };
DB.opcoesVenda.velocidades = Array.isArray(DB.opcoesVenda.velocidades) ? DB.opcoesVenda.velocidades : [];
DB.opcoesVenda.formasPagamento = Array.isArray(DB.opcoesVenda.formasPagamento) ? DB.opcoesVenda.formasPagamento : [];
DB.opcoesVenda.valores = Array.isArray(DB.opcoesVenda.valores) ? DB.opcoesVenda.valores : [];

if (!DB.statusFlags.find(f => f && f.nome === 'Pendente')) {
    DB.statusFlags.unshift({ id: Date.now(), nome: 'Pendente', cor: '#ffa502' });
}

DB.usuarios.forEach(u => {
    if (!u || typeof u !== 'object') return;
    if (!u.categoria) u.categoria = u.tipo || 'vendedor';
    if (!u.tipo) u.tipo = u.categoria || 'vendedor';
    if (!u.equipe) u.equipe = 'Geral';
});

// ===== CACHE DE SINCRONIZAÇÕES =====
const CACHE_SYNC = {};
const CACHE_DURATION = 60000; // 1 minuto
let debounceTimer;

// ===== FUNÇÕES AUXILIARES DE DATA =====
function hojeBR() {
  const d = new Date();
  const day = String(d.getDate()).padStart(2, '0');
  const month = String(d.getMonth() + 1).padStart(2, '0');
  return `${day}/${month}/${d.getFullYear()}`;
}

function parseDateBR(str) {
  if (!str) return null;
  const partes = str.split('/');
  if (partes.length === 3) {
    const d = parseInt(partes[0], 10);
    const m = parseInt(partes[1], 10) - 1;
    const y = parseInt(partes[2], 10);
    const date = new Date(y, m, d);
    if (date.getFullYear() === y && date.getMonth() === m && date.getDate() === d) return date;
  }
  const date = new Date(str);
  if (!isNaN(date.getTime())) return date;
  return null;
}

function formatarBR(str) {
  const date = parseDateBR(str);
  return date ? date.toLocaleDateString('pt-BR') : (str || '');
}

function dataParaBR(d) {
  if (!d || !(d instanceof Date) || isNaN(d.getTime())) return '';
  return `${String(d.getDate()).padStart(2,'0')}/${String(d.getMonth()+1).padStart(2,'0')}/${d.getFullYear()}`;
}

// ===== CONFIGURAÇÕES =====
const GOOGLE_SHEET_VENDAS_URL = 'https://script.google.com/macros/s/AKfycbwSnjcwGLyqcdTrjcNetQLv09Rjjli6fVurJmRoXGp6uayLgaF3KVMuhecss-_1IOcMaw/exec';
const STAGE_FRONTEND_VERSAO = '20260924-STABLE-SYNC-6';

let sessao = null;
try {
    const sessaoRaw = sessionStorage.getItem('stage_session');
    sessao = sessaoRaw ? JSON.parse(sessaoRaw) : null;
    if (sessao && typeof sessao !== 'object') sessao = null;
} catch (e) {
    console.warn('Sessão local inválida. Limpando apenas a sessão deste navegador.', e);
    try { sessionStorage.removeItem('stage_session'); } catch (_) {}
    sessao = null;
}
let comparativoAtual = 'diario';
let graficoVendedoresInstance = null;
let vendaSendoVisualizada = null;
let paginaAtualAtivacoes = 1;
let paginaAtualVendasAprovadas = 1;
const itensPorPagina = 15;

function findAtivacaoById(id) {
    const idStr = String(id ?? '');
    return DB.ativacoes.find(x => String(x.id) === idStr);
}

// ===== RELÓGIO GLOBAL =====
setInterval(() => {
    const agora = new Date();
    const diasSemana = ['DOMINGO','SEGUNDA','TERÇA','QUARTA','QUINTA','SEXTA','SÁBADO'];
    const meses = ['JANEIRO','FEVEREIRO','MARÇO','ABRIL','MAIO','JUNHO','JULHO','AGOSTO','SETEMBRO','OUTUBRO','NOVEMBRO','DEZEMBRO'];
    const dataFormatada = `${diasSemana[agora.getDay()]}, ${agora.getDate()} DE ${meses[agora.getMonth()]} DE ${agora.getFullYear()}`;
    const horas = String(agora.getHours()).padStart(2,'0');
    const minutos = String(agora.getMinutes()).padStart(2,'0');
    const segundos = String(agora.getSeconds()).padStart(2,'0');
    const periodo = agora.getHours() < 12 ? '☀️ MANHÃ' : agora.getHours() < 18 ? '🌤️ TARDE' : '🌙 NOITE';

    ['dataAtual','dataAtualAtivacoes'].forEach(id => { const el = document.getElementById(id); if(el) el.textContent = dataFormatada; });
    ['horaAtual','horaAtualAtivacoes'].forEach(id => { const el = document.getElementById(id); if(el) el.textContent = `${horas}:${minutos}:${segundos}`; });
    ['periodoDia','periodoDiaAtivacoes'].forEach(id => { const el = document.getElementById(id); if(el) el.textContent = periodo; });

    const dataElV = document.getElementById('dataAtualVendedor');
    const horaElV = document.getElementById('horaAtualVendedor');
    const periodoElV = document.getElementById('periodoDiaVendedor');
    if(dataElV) dataElV.textContent = dataFormatada;
    if(horaElV) horaElV.textContent = `${horas}:${minutos}:${segundos}`;
    if(periodoElV) periodoElV.textContent = periodo;
}, 1000);

// ===== AUTENTICAÇÃO =====
let loginEmAndamento = false;

async function autenticarUsuario(usuario, senha) {
    autenticarUsuario.ultimoResultado = null;

    const resp = await consultarSheetUsuarios(usuario, senha);
    autenticarUsuario.ultimoResultado = resp || null;

    if (resp && resp.autorizado === true) {
        return {
            id: Number(resp.id) || resp.id || Date.now(),
            usuario: resp.usuario || usuario,
            nome: resp.nome || usuario,
            email: resp.email || '',
            tipo: resp.categoria || 'vendedor',
            equipe: resp.equipe || 'Geral'
        };
    }

    // IMPORTANTE: não existe mais fallback de senha pelo localStorage.
    // Assim Chrome/Edge/Firefox não podem autenticar com caches diferentes.
    return null;
}

function consultarSheetUsuarios(usuario, senha) {
    return fetchFromGS(
        'autenticar',
        { usuario: String(usuario || '').trim(), senha: String(senha || '') },
        {
            timeoutMs: 15000,
            retries: 1,
            cache: false,
            dedupe: false
        }
    );
}

async function fazerLogin() {
    if (loginEmAndamento) return;

    const usuarioEl = document.getElementById('usuario');
    const senhaEl = document.getElementById('senha');
    const erro = document.getElementById('mensagemErro');

    const usuario = usuarioEl ? usuarioEl.value.trim() : '';
    const senha = senhaEl ? senhaEl.value : '';

    if (!usuario || !senha) {
        if (erro) {
            erro.innerHTML = '<i class="fas fa-exclamation-triangle"></i> Preencha todos os campos!';
            erro.style.color = '#ffa502';
        }
        return;
    }

    loginEmAndamento = true;
    const btnLogin = document.querySelector('#loginScreen button[onclick*="fazerLogin"]');
    const htmlBotaoOriginal = btnLogin ? btnLogin.innerHTML : '';

    if (btnLogin) {
        btnLogin.disabled = true;
        btnLogin.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Conectando...';
    }

    if (erro) {
        erro.innerHTML = '<i class="fas fa-circle-notch fa-spin"></i> Validando acesso no servidor...';
        erro.style.color = '#74b9ff';
    }

    try {
        const user = await autenticarUsuario(usuario, senha);

        if (user) {
            sessao = {
                id: user.id,
                usuario: user.usuario || usuario,
                nome: user.nome,
                email: user.email || '',
                tipo: user.tipo || 'vendedor',
                equipe: user.equipe || 'Geral'
            };

            try {
                sessionStorage.setItem('stage_session', JSON.stringify(sessao));
            } catch (storageErr) {
                console.warn('Não foi possível persistir a sessão neste navegador:', storageErr);
            }

            if (erro) {
                erro.innerHTML = '<i class="fas fa-check-circle"></i> Login realizado! Redirecionando...';
                erro.style.color = '#2ed573';
            }

            const lembrar = document.getElementById('lembrar');
            if (lembrar && lembrar.checked) {
                try { localStorage.setItem('stage_remember', usuario); } catch (_) {}
            } else {
                try { localStorage.removeItem('stage_remember'); } catch (_) {}
            }

            // Não precisamos esperar artificialmente 600 ms.
            if (user.tipo === 'admin') mostrarAdmin();
            else mostrarVendedor();
            return;
        }

        const resultado = autenticarUsuario.ultimoResultado || {};
        const motivo = resultado.motivo || resultado.erro || 'Usuário ou senha inválidos';

        if (erro) {
            erro.innerHTML = '<i class="fas fa-times-circle"></i> ' + stageEscapeHtml(motivo);
            erro.style.color = '#ff4757';
        }

        // Só limpa senha quando o servidor RESPONDEU que o acesso é inválido.
        if (senhaEl) {
            senhaEl.value = '';
            senhaEl.focus();
        }

    } catch (e) {
        console.error('Falha de conexão durante o login:', e);

        if (erro) {
            const offline = typeof navigator !== 'undefined' && navigator.onLine === false;
            erro.innerHTML = offline
                ? '<i class="fas fa-wifi"></i> Sem conexão com a internet. Verifique sua rede.'
                : '<i class="fas fa-server"></i> O servidor demorou para responder. Tente novamente.';
            erro.style.color = '#ff9f43';
        }
        // Em erro de rede NÃO apagamos a senha digitada.
    } finally {
        loginEmAndamento = false;
        if (btnLogin) {
            btnLogin.disabled = false;
            btnLogin.innerHTML = htmlBotaoOriginal || '<i class="fas fa-sign-in-alt"></i> Entrar';
        }
    }
}

// ===== FUNÇÕES DE REDE =====
const STAGE_ACOES_LEITURA = new Set([
    'statusBackend',
    'syncState',
    'bootstrap',
    'snapshotConfiguracoes',
    'autenticar',
    'snapshotOperacional',
    'consultarVendaPorUuid',
    'listarUsuarios',
    'listarStatusFlags',
    'listarMetasVendas',
    'listarProdutos',
    'listarMetasProdutos',
    'listarOpcoesVenda',
    'listarMetasInstalacoes',
    'listarPromocoes',
    'consultarTratando',
    'listarPendentes',
    'listarVendas',
    'listarVendasRecentes',
    'carregarDB'
]);

// Escritas abaixo são idempotentes no backend CONNECTION-FINAL e podem ser
// repetidas quando a conexão cai antes da confirmação chegar ao navegador.
const STAGE_ACOES_ESCRITA_IDEMPOTENTE = new Set([
    'adicionarUsuario',
    'editarUsuario',
    'removerUsuario',
    'adicionarPendente',
    'atualizarTratando',
    'atualizarInfoAdicional',
    'atualizarPendente',
    'aprovarVenda',
    'editarVenda',
    'atualizarInstalacao',
    'excluirVenda'
]);

const STAGE_REDE_CACHE = new Map();
const STAGE_REDE_EM_ANDAMENTO = new Map();
let stageJsonpCounter = 0;
let STAGE_REDE_EPOCH = 0;
let stageFalhasConsecutivas = 0;

const STAGE_CACHE_TTL = {
    // Dados operacionais não usam cache: a planilha é a fonte de verdade.
    snapshotOperacional: 0,
    consultarVendaPorUuid: 0,
    listarPendentes: 0,
    listarVendas: 0,
    listarUsuarios: 15000,
    listarStatusFlags: 30000,
    listarMetasVendas: 30000,
    listarProdutos: 30000,
    listarMetasProdutos: 30000,
    listarOpcoesVenda: 30000,
    listarMetasInstalacoes: 30000,
    listarPromocoes: 30000,
    carregarDB: 10000
};

function stageEscapeHtml(valor) {
    return String(valor == null ? '' : valor)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#039;');
}

function stageNormalizarTexto(valor) {
    return String(valor || '')
        .trim()
        .toLocaleLowerCase('pt-BR');
}


// ===== ORDEM CRONOLÓGICA ROBUSTA =====
// O Google Sheets pode exibir CreatedAt como número, notação científica,
// data formatada ou texto. Esta função transforma qualquer formato válido
// em timestamp sem deixar uma venda recém-aprovada cair para o fim da lista.
function stageNormalizarTimestamp(valor, dataFallback) {
    if (valor instanceof Date && !isNaN(valor.getTime())) return valor.getTime();

    if (typeof valor === 'number' && Number.isFinite(valor)) {
        // Epoch em ms (padrão do CRM).
        if (valor > 100000000000) return valor;
        // Epoch em segundos, caso algum legado tenha sido salvo assim.
        if (valor > 1000000000) return valor * 1000;
        // Serial de data do Google Sheets/Excel.
        if (valor > 20000 && valor < 100000) {
            return Math.round((valor - 25569) * 86400000);
        }
    }

    const texto = String(valor == null ? '' : valor).trim();
    if (texto) {
        const numero = Number(texto.replace(',', '.'));
        if (Number.isFinite(numero)) {
            if (numero > 100000000000) return numero;
            if (numero > 1000000000) return numero * 1000;
            if (numero > 20000 && numero < 100000) return Math.round((numero - 25569) * 86400000);
        }

        const dataBR = parseDateBR(texto);
        if (dataBR && !isNaN(dataBR.getTime())) return dataBR.getTime();
    }

    const fallback = parseDateBR(dataFallback || '');
    return fallback && !isNaN(fallback.getTime()) ? fallback.getTime() : 0;
}

function stageOrdemVenda(venda) {
    if (!venda) return 0;
    return stageNormalizarTimestamp(venda.createdAt, venda.data);
}

// ===== PROTEÇÃO CONTRA VENDAS DUPLICADAS =====
// UUID é a chave principal. Para registros antigos sem UUID confiável,
// usa CPF + Contrato como segunda proteção.
function stageDeduplicarVendas(lista) {
    const uuids = new Set();
    const chavesSecundarias = new Set();
    const resultado = [];

    (Array.isArray(lista) ? lista : []).forEach(v => {
        if (!v || typeof v !== 'object') return;

        const uuid = String(v.UUID || v.uuid || v.id || '').trim().toLowerCase();
        const cpf = String(v.CPF || v.cpf || '').replace(/\D/g, '');
        const contrato = String(v.Contrato || v.contrato || '').trim().toUpperCase();
        const chaveSecundaria = (cpf && contrato) ? cpf + '|' + contrato : '';

        // Registros modernos possuem UUID. Nesse caso, UUID é a ÚNICA chave
        // capaz de declarar duplicidade. Duas vendas válidas nunca podem sumir
        // só porque têm o mesmo CPF/Contrato.
        if (uuid) {
            if (uuids.has(uuid)) return;
            uuids.add(uuid);
            if (chaveSecundaria) chavesSecundarias.add(chaveSecundaria);
            resultado.push(v);
            return;
        }

        // Somente registros legados, realmente sem UUID, usam CPF+Contrato.
        if (chaveSecundaria && chavesSecundarias.has(chaveSecundaria)) return;
        if (chaveSecundaria) chavesSecundarias.add(chaveSecundaria);
        resultado.push(v);
    });

    return resultado;
}

function stageGerarUUID() {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
        return crypto.randomUUID();
    }

    if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
        const bytes = new Uint8Array(16);
        crypto.getRandomValues(bytes);
        bytes[6] = (bytes[6] & 0x0f) | 0x40;
        bytes[8] = (bytes[8] & 0x3f) | 0x80;
        const hex = Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
        return hex.slice(0, 8) + '-' + hex.slice(8, 12) + '-' + hex.slice(12, 16) + '-' + hex.slice(16, 20) + '-' + hex.slice(20);
    }

    return 'stage-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 12);
}

function stageDormir(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
}

function stageChaveRede(acao, params) {
    const entries = Object.keys(params || {})
        .sort()
        .map(k => [k, String(params[k] == null ? '' : params[k])]);
    // O epoch impede que uma leitura antiga ainda em andamento seja reutilizada
    // imediatamente depois de uma gravação. Isso elimina o caso clássico em que
    // uma venda era aprovada na planilha e sumia do CRM por alguns segundos.
    return STAGE_REDE_EPOCH + '|' + acao + '|' + JSON.stringify(entries);
}

function stageInvalidarCacheRede() {
    STAGE_REDE_CACHE.clear();
    STAGE_REDE_EPOCH++;
}

function stageSetConnectionState(estado, detalhe = '') {
    const texto = document.querySelector('.login-footer p');
    const dots = Array.from(document.querySelectorAll('.connection-dots .dot'));

    if (dots.length) {
        dots.forEach(d => d.classList.remove('active'));
        if (estado === 'online') {
            dots.forEach(d => d.classList.add('active'));
        } else if (estado === 'reconnecting') {
            dots[0] && dots[0].classList.add('active');
            dots[1] && dots[1].classList.add('active');
        } else if (estado === 'offline') {
            dots[0] && dots[0].classList.add('active');
        }
    }

    if (texto) {
        if (estado === 'online') texto.textContent = detalhe || 'Servidor conectado';
        else if (estado === 'reconnecting') texto.textContent = detalhe || 'Reconectando ao servidor...';
        else if (estado === 'offline') texto.textContent = detalhe || 'Sem conexão com o servidor';
        else texto.textContent = detalhe || 'Conectando ao servidor seguro...';
    }
}

function stageRegistrarSucessoRede() {
    stageFalhasConsecutivas = 0;
    stageSetConnectionState('online');
}

function stageRegistrarFalhaRede(erro) {
    stageFalhasConsecutivas++;
    const offline = (typeof navigator !== 'undefined' && navigator.onLine === false) || (erro && erro.code === 'STAGE_OFFLINE');
    stageSetConnectionState(offline ? 'offline' : 'reconnecting');
}

let stageSalvarDBTimer = null;
let stageSalvarDBPendente = false;

function stagePersistirDBAgora() {
    if (stageSalvarDBTimer) {
        clearTimeout(stageSalvarDBTimer);
        stageSalvarDBTimer = null;
    }

    try {
        localStorage.setItem(STAGE_VIEW_CACHE_KEY, JSON.stringify(DB));
        stageSalvarDBPendente = false;
        return true;
    } catch (e) {
        // LocalStorage é apenas cache. Não derrubamos o CRM se um navegador
        // estiver com quota cheia/bloqueada.
        console.warn('Não foi possível atualizar o cache visual local:', e);
        return false;
    }
}

function salvarDB(imediato = false) {
    stageSalvarDBPendente = true;

    if (imediato) {
        return stagePersistirDBAgora();
    }

    // Evita dezenas de JSON.stringify/localStorage seguidos durante sincronizações.
    // O estado em memória (DB) continua atualizado imediatamente.
    if (stageSalvarDBTimer) clearTimeout(stageSalvarDBTimer);
    stageSalvarDBTimer = setTimeout(stagePersistirDBAgora, 180);
    return true;
}

window.addEventListener('pagehide', () => {
    if (stageSalvarDBPendente) stagePersistirDBAgora();
});

document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden' && stageSalvarDBPendente) {
        stagePersistirDBAgora();
    }
});

function stageJsonpUmaTentativa(acao, params, timeoutMs) {
    return new Promise((resolve, reject) => {
        const callbackName = 'stageCb_' + Date.now() + '_' + (++stageJsonpCounter) + '_' + Math.random().toString(36).slice(2, 8);
        const urlParams = new URLSearchParams();
        urlParams.set('acao', acao);
        urlParams.set('callback', callbackName);
        urlParams.set('_ts', String(Date.now()));

        Object.keys(params || {}).forEach(key => {
            const value = params[key];
            if (value === undefined || value === null) return;
            urlParams.set(key, String(value));
        });

        const script = document.createElement('script');
        script.async = true;
        script.src = GOOGLE_SHEET_VENDAS_URL + '?' + urlParams.toString();

        let finalizado = false;

        const removerScript = () => {
            try {
                if (script.parentNode) script.parentNode.removeChild(script);
            } catch (_) {}
        };

        const limparCallback = (atrasado) => {
            if (atrasado) {
                // Evita ReferenceError caso uma resposta antiga chegue logo após timeout.
                window[callbackName] = function() {};
                setTimeout(() => {
                    try { delete window[callbackName]; } catch (_) { window[callbackName] = undefined; }
                }, 60000);
            } else {
                try { delete window[callbackName]; } catch (_) { window[callbackName] = undefined; }
            }
        };

        const timeout = setTimeout(() => {
            if (finalizado) return;
            finalizado = true;
            removerScript();
            limparCallback(true);
            const erro = new Error('Tempo limite excedido ao comunicar com o Google Apps Script.');
            erro.code = 'STAGE_TIMEOUT';
            erro.acao = acao;
            reject(erro);
        }, Math.max(3000, Number(timeoutMs) || 20000));

        window[callbackName] = (res) => {
            if (finalizado) return;
            finalizado = true;
            clearTimeout(timeout);
            removerScript();
            limparCallback(false);
            resolve(res);
        };

        script.onerror = () => {
            if (finalizado) return;
            finalizado = true;
            clearTimeout(timeout);
            removerScript();
            limparCallback(false);
            const erro = new Error('Falha de rede ao carregar resposta do Google Apps Script.');
            erro.code = 'STAGE_NETWORK';
            erro.acao = acao;
            reject(erro);
        };

        (document.head || document.body || document.documentElement).appendChild(script);
    });
}


async function stagePostSemResposta(acao, params = {}, timeoutMs = 30000) {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        const erro = new Error('Sem conexão com a internet.');
        erro.code = 'STAGE_OFFLINE';
        throw erro;
    }

    const body = new URLSearchParams();
    body.set('acao', acao);
    body.set('_ts', String(Date.now()));
    Object.keys(params || {}).forEach(key => {
        const value = params[key];
        if (value === undefined || value === null) return;
        body.set(key, String(value));
    });

    const controller = (typeof AbortController !== 'undefined') ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), Math.max(5000, Number(timeoutMs) || 30000)) : null;

    try {
        // no-cors é proposital: Apps Script pode redirecionar a resposta e o
        // navegador não precisa lê-la. A confirmação real é feita em seguida
        // consultando o UUID pelo JSONP, que é uma chamada pequena e confiável.
        await fetch(GOOGLE_SHEET_VENDAS_URL, {
            method: 'POST',
            mode: 'no-cors',
            cache: 'no-store',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8' },
            body: body.toString(),
            signal: controller ? controller.signal : undefined
        });
        return true;
    } catch (e) {
        if (e && e.name === 'AbortError') {
            const erro = new Error('Tempo limite excedido ao enviar dados ao Google Apps Script.');
            erro.code = 'STAGE_TIMEOUT';
            throw erro;
        }
        throw e;
    } finally {
        if (timer) clearTimeout(timer);
    }
}


// ===== GERENCIADOR CENTRAL DE CONEXÃO =====
// Cada navegador limita sua própria concorrência para não criar rajadas no Apps Script.
const STAGE_REDE_LIMITES = { leitura: 2, escrita: 1 };
const STAGE_REDE_ATIVOS = { leitura: 0, escrita: 0 };
const STAGE_REDE_FILAS = { leitura: [], escrita: [] };

function stageComSlotRede(tipo, tarefa) {
    const classe = tipo === 'escrita' ? 'escrita' : 'leitura';
    return new Promise((resolve, reject) => {
        const executar = async () => {
            STAGE_REDE_ATIVOS[classe]++;
            try { resolve(await tarefa()); }
            catch (e) { reject(e); }
            finally {
                STAGE_REDE_ATIVOS[classe] = Math.max(0, STAGE_REDE_ATIVOS[classe] - 1);
                const proxima = STAGE_REDE_FILAS[classe].shift();
                if (proxima) proxima();
            }
        };
        if (STAGE_REDE_ATIVOS[classe] < STAGE_REDE_LIMITES[classe]) executar();
        else STAGE_REDE_FILAS[classe].push(executar);
    });
}

function fetchFromGS(acao, params = {}, opcoes = {}) {
    const leitura = STAGE_ACOES_LEITURA.has(acao);
    const idempotente = STAGE_ACOES_ESCRITA_IDEMPOTENTE.has(acao);
    const autenticacao = acao === 'autenticar';
    const chave = stageChaveRede(acao, params);

    const ttlPadrao = STAGE_CACHE_TTL[acao] || 0;
    const usarCache = opcoes.cache !== undefined ? !!opcoes.cache : (leitura && !autenticacao && ttlPadrao > 0);
    const dedupe = opcoes.dedupe !== undefined ? !!opcoes.dedupe : (leitura && !autenticacao);

    // Timeouts curtos: uma chamada lenta não pode congelar a interface por 30-90s.
    const timeoutMs = Number(opcoes.timeoutMs) || (autenticacao ? 15000 : (leitura ? 10000 : 12000));
    const retries = opcoes.retries !== undefined
        ? Math.max(0, Number(opcoes.retries) || 0)
        : (autenticacao ? 1 : (leitura ? 1 : (idempotente ? 1 : 0)));

    if (usarCache) {
        const cached = STAGE_REDE_CACHE.get(chave);
        if (cached && cached.expira > Date.now()) return Promise.resolve(cached.valor);
        if (cached) STAGE_REDE_CACHE.delete(chave);
    }

    if (dedupe && STAGE_REDE_EM_ANDAMENTO.has(chave)) {
        return STAGE_REDE_EM_ANDAMENTO.get(chave);
    }

    const tarefaBase = async () => {
        let ultimoErro = null;
        for (let tentativa = 0; tentativa <= retries; tentativa++) {
            try {
                if (typeof navigator !== 'undefined' && navigator.onLine === false) {
                    const offlineErr = new Error('Sem conexão com a internet.');
                    offlineErr.code = 'STAGE_OFFLINE';
                    throw offlineErr;
                }

                if (tentativa > 0) stageSetConnectionState('reconnecting');
                const resp = await stageJsonpUmaTentativa(acao, params, timeoutMs);
                stageRegistrarSucessoRede();

                if (usarCache) {
                    const ttl = Number(opcoes.cacheTtlMs) || ttlPadrao;
                    if (ttl > 0) STAGE_REDE_CACHE.set(chave, { valor: resp, expira: Date.now() + ttl });
                }

                if (!leitura) stageInvalidarCacheRede();
                return resp;
            } catch (erro) {
                ultimoErro = erro;
                stageRegistrarFalhaRede(erro);
                if (tentativa >= retries) break;
                // Backoff curto e com jitter para PCs diferentes não repetirem no mesmo instante.
                await stageDormir(350 + Math.floor(Math.random() * 350) + (tentativa * 450));
            }
        }
        if (ultimoErro) {
            ultimoErro.tentativas = retries + 1;
            ultimoErro.acao = acao;
        }
        throw ultimoErro || new Error('Falha desconhecida de comunicação.');
    };

    const tarefa = stageComSlotRede(leitura ? 'leitura' : 'escrita', tarefaBase);
    if (dedupe) STAGE_REDE_EM_ANDAMENTO.set(chave, tarefa);
    return tarefa.finally(() => {
        if (dedupe && STAGE_REDE_EM_ANDAMENTO.get(chave) === tarefa) STAGE_REDE_EM_ANDAMENTO.delete(chave);
    });
}

// Mantém o nome antigo para não quebrar nenhuma chamada existente,
// porém agora recebe confirmação real do Apps Script via JSONP.
async function postParaGoogleSheets(acao, dados = {}) {
    return fetchFromGS(acao, dados, {
        cache: false,
        dedupe: false,
        retries: STAGE_ACOES_ESCRITA_IDEMPOTENTE.has(acao) ? 1 : 0,
        timeoutMs: 12000
    });
}

async function testarConexaoStage() {
    const inicio = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
    try {
        const resposta = await fetchFromGS('statusBackend', {}, { cache: false, dedupe: false, retries: 1, timeoutMs: 12000 });
        const fim = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
        const resultado = { ok: !!(resposta && resposta.ok), ms: Math.round(fim - inicio), resposta };
        console.log('STAGE conexão:', resultado);
        return resultado;
    } catch (erro) {
        const fim = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
        const resultado = { ok: false, ms: Math.round(fim - inicio), erro: erro && erro.message ? erro.message : String(erro) };
        console.error('STAGE conexão:', resultado);
        return resultado;
    }
}


// ===== FILA PERSISTENTE DE RECUPERAÇÃO (IndexedDB) =====
// O banco oficial continua sendo o Google Sheets. IndexedDB guarda SOMENTE
// operações ainda não confirmadas pelo servidor, para sobreviver a refresh/queda de rede.
const STAGE_OUTBOX_VENDAS_KEY = 'stage_outbox_vendas_v2'; // somente migração da versão anterior
const STAGE_OUTBOX_EXCLUSOES_KEY = 'stage_outbox_exclusoes_v1'; // somente migração
const STAGE_IDB_NAME = 'stage_crm_recovery_v1';
const STAGE_IDB_STORE = 'operations';

let stageProcessandoOutbox = false;
let stageProcessandoExclusoes = false;
let stageMutacoesAtivas = 0;
let stageOutboxRetryTimer = null;
let stageExclusoesRetryTimer = null;
let stageFilaVendasMem = [];
let stageFilaExclusoesMem = [];
let stageFilaInicializada = null;

function stageEntrarMutacao() { stageMutacoesAtivas++; }
function stageSairMutacao() { stageMutacoesAtivas = Math.max(0, stageMutacoesAtivas - 1); }

function stageIdbAbrir() {
    return new Promise((resolve, reject) => {
        if (!('indexedDB' in window)) return reject(new Error('IndexedDB indisponível'));
        const req = indexedDB.open(STAGE_IDB_NAME, 1);
        req.onupgradeneeded = () => {
            const db = req.result;
            if (!db.objectStoreNames.contains(STAGE_IDB_STORE)) {
                const store = db.createObjectStore(STAGE_IDB_STORE, { keyPath: 'id' });
                store.createIndex('tipo', 'tipo', { unique: false });
            }
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error || new Error('Falha ao abrir IndexedDB'));
    });
}

async function stageIdbListar() {
    const db = await stageIdbAbrir();
    try {
        return await new Promise((resolve, reject) => {
            const tx = db.transaction(STAGE_IDB_STORE, 'readonly');
            const req = tx.objectStore(STAGE_IDB_STORE).getAll();
            req.onsuccess = () => resolve(Array.isArray(req.result) ? req.result : []);
            req.onerror = () => reject(req.error);
        });
    } finally { db.close(); }
}

async function stageIdbSalvar(registro) {
    const db = await stageIdbAbrir();
    try {
        await new Promise((resolve, reject) => {
            const tx = db.transaction(STAGE_IDB_STORE, 'readwrite');
            tx.objectStore(STAGE_IDB_STORE).put(registro);
            tx.oncomplete = () => resolve(true);
            tx.onerror = () => reject(tx.error);
            tx.onabort = () => reject(tx.error || new Error('Transação IndexedDB abortada'));
        });
        return true;
    } finally { db.close(); }
}

async function stageIdbExcluir(id) {
    const db = await stageIdbAbrir();
    try {
        await new Promise((resolve, reject) => {
            const tx = db.transaction(STAGE_IDB_STORE, 'readwrite');
            tx.objectStore(STAGE_IDB_STORE).delete(id);
            tx.oncomplete = () => resolve(true);
            tx.onerror = () => reject(tx.error);
        });
    } finally { db.close(); }
}

async function stageFilaInicializar() {
    if (stageFilaInicializada) return stageFilaInicializada;
    stageFilaInicializada = (async () => {
        try {
            // Pede armazenamento persistente quando o navegador oferece suporte.
            if (navigator.storage && navigator.storage.persist) {
                navigator.storage.persist().catch(() => {});
            }

            // Migra filas antigas do localStorage uma única vez.
            for (const [key, tipo] of [[STAGE_OUTBOX_VENDAS_KEY, 'venda'], [STAGE_OUTBOX_EXCLUSOES_KEY, 'exclusao']]) {
                try {
                    const raw = localStorage.getItem(key);
                    const lista = raw ? JSON.parse(raw) : [];
                    if (Array.isArray(lista)) {
                        for (const item of lista) {
                            const uuid = String(item && (item.uuid || (item.venda && item.venda.uuid)) || '').trim();
                            if (!uuid) continue;
                            await stageIdbSalvar({
                                id: tipo + ':' + uuid,
                                tipo,
                                uuid,
                                venda: tipo === 'venda' ? item.venda : undefined,
                                criadoEm: Number(item.criadoEm || Date.now()),
                                tentativas: Number(item.tentativas || 0),
                                ultimoErro: item.ultimoErro || ''
                            });
                        }
                    }
                    localStorage.removeItem(key);
                } catch (_) {}
            }

            const registros = await stageIdbListar();
            stageFilaVendasMem = registros.filter(x => x && x.tipo === 'venda' && x.uuid && x.venda)
                .map(x => ({ uuid: x.uuid, venda: x.venda, criadoEm: x.criadoEm, tentativas: x.tentativas || 0, ultimoErro: x.ultimoErro || '' }));
            stageFilaExclusoesMem = registros.filter(x => x && x.tipo === 'exclusao' && x.uuid)
                .map(x => ({ uuid: x.uuid, criadoEm: x.criadoEm, tentativas: x.tentativas || 0, ultimoErro: x.ultimoErro || '' }));
            return true;
        } catch (e) {
            console.error('Fila persistente indisponível:', e);
            stageFilaVendasMem = [];
            stageFilaExclusoesMem = [];
            return false;
        }
    })();
    return stageFilaInicializada;
}

function stageLerOutboxVendas() { return stageFilaVendasMem.slice(); }
function stageLerOutboxExclusoes() { return stageFilaExclusoesMem.slice(); }

async function stageEnfileirarVenda(venda) {
    await stageFilaInicializar();
    if (!venda || !venda.uuid) return false;
    const uuid = String(venda.uuid);
    const idx = stageFilaVendasMem.findIndex(x => String(x.uuid) === uuid);
    const item = { uuid, venda, criadoEm: idx >= 0 ? stageFilaVendasMem[idx].criadoEm : Date.now(), tentativas: idx >= 0 ? Number(stageFilaVendasMem[idx].tentativas || 0) : 0 };
    try {
        await stageIdbSalvar({ id: 'venda:' + uuid, tipo: 'venda', ...item });
        if (idx >= 0) stageFilaVendasMem[idx] = item; else stageFilaVendasMem.push(item);
        return true;
    } catch (e) {
        console.error('Não foi possível proteger a venda em IndexedDB:', e);
        return false;
    }
}

function stageRemoverOutboxVenda(uuid) {
    const id = String(uuid || '');
    if (!id) return;
    stageFilaVendasMem = stageFilaVendasMem.filter(x => String(x.uuid) !== id);
    stageIdbExcluir('venda:' + id).catch(e => console.warn('Limpeza da fila de venda:', e));
}

async function stageEnfileirarExclusao(uuid) {
    await stageFilaInicializar();
    const id = String(uuid || '').trim();
    if (!id) return false;
    const idx = stageFilaExclusoesMem.findIndex(x => String(x.uuid) === id);
    const item = { uuid: id, criadoEm: idx >= 0 ? stageFilaExclusoesMem[idx].criadoEm : Date.now(), tentativas: idx >= 0 ? Number(stageFilaExclusoesMem[idx].tentativas || 0) : 0 };
    try {
        await stageIdbSalvar({ id: 'exclusao:' + id, tipo: 'exclusao', ...item });
        if (idx >= 0) stageFilaExclusoesMem[idx] = item; else stageFilaExclusoesMem.push(item);
        return true;
    } catch (e) {
        console.error('Não foi possível proteger a exclusão em IndexedDB:', e);
        return false;
    }
}

function stageRemoverOutboxExclusao(uuid) {
    const id = String(uuid || '').trim();
    stageFilaExclusoesMem = stageFilaExclusoesMem.filter(x => String(x.uuid) !== id);
    stageIdbExcluir('exclusao:' + id).catch(e => console.warn('Limpeza da fila de exclusão:', e));
}

function stageUuidsExclusaoPendente() {
    return new Set(stageFilaExclusoesMem.map(x => String(x.uuid || '')).filter(Boolean));
}

function stageFiltrarExclusoesPendentes(lista) {
    const ids = stageUuidsExclusaoPendente();
    if (!ids.size) return Array.isArray(lista) ? lista : [];
    return (Array.isArray(lista) ? lista : []).filter(v => !ids.has(String(v && (v.UUID || v.uuid || v.id) || '')));
}

function stageAgendarOutbox(delayMs = 2500) {
    if (stageOutboxRetryTimer) clearTimeout(stageOutboxRetryTimer);
    stageOutboxRetryTimer = setTimeout(() => {
        stageOutboxRetryTimer = null;
        stageProcessarOutboxVendas(true).catch(() => {});
    }, Math.max(1000, Number(delayMs) || 2500));
}

function stageAgendarExclusoes(delayMs = 3500) {
    if (stageExclusoesRetryTimer) clearTimeout(stageExclusoesRetryTimer);
    stageExclusoesRetryTimer = setTimeout(() => {
        stageExclusoesRetryTimer = null;
        stageProcessarOutboxExclusoes().catch(() => {});
    }, Math.max(1000, Number(delayMs) || 3500));
}

async function stageConsultarVendaServidor(uuid, opcoes = {}) {
    const id = String(uuid || '').trim();
    if (!id) return null;
    try {
        return await fetchFromGS('consultarVendaPorUuid', { uuid: id }, {
            cache: false,
            dedupe: false,
            retries: opcoes.retries !== undefined ? opcoes.retries : 0,
            timeoutMs: opcoes.timeoutMs || 5000
        });
    } catch (e) {
        if (!opcoes.silencioso) console.warn('Não foi possível confirmar UUID no servidor:', e);
        return null;
    }
}

async function stageEsperarVendaNoServidor(uuid, tentativas = 2, intervalo = 450, timeoutMs = 4500) {
    let ultimo = null;
    for (let i = 0; i < tentativas; i++) {
        ultimo = await stageConsultarVendaServidor(uuid, {
            retries: 0,
            silencioso: true,
            timeoutMs
        });
        if (ultimo && ultimo.ok && ultimo.estado && ultimo.estado !== 'NAO_ENCONTRADA') return ultimo;
        if (i < tentativas - 1) await stageDormir(intervalo);
    }
    return ultimo;
}

function stageAprovacaoConfirmada(resposta) {
    return !!(resposta && resposta.ok && resposta.aprovacaoCompleta === true);
}

async function stageEnviarPendenteRobusto(venda) {
    if (!venda || !venda.uuid) throw new Error('Venda sem UUID.');

    // Dispara o POST imediatamente. Não esperamos 30+ segundos pela resposta opaca.
    // A confirmação é feita por UUID numa chamada curta em paralelo.
    const envioPost = stagePostSemResposta(
        'adicionarPendente',
        { venda: JSON.stringify(venda) },
        12000
    ).catch(e => {
        console.warn('POST da venda ainda não foi confirmado pelo navegador:', e);
        return false;
    });

    // Dá um pequeno tempo para o Apps Script começar a gravação.
    await stageDormir(550);

    const confirmado = await stageEsperarVendaNoServidor(venda.uuid, 1, 0, 5000);
    if (confirmado && confirmado.ok && confirmado.estado !== 'NAO_ENCONTRADA') {
        return confirmado;
    }

    // Não deixa o vendedor preso no botão "Enviando..." enquanto o Apps Script
    // está em cold start ou a rede oscila. O POST continua e a outbox confirma
    // em segundo plano com o MESMO UUID.
    envioPost.catch(() => {});
    const erro = new Error('Venda aguardando confirmação em segundo plano.');
    erro.code = 'STAGE_PENDING_CONFIRMATION';
    throw erro;
}

async function stageProcessarOutboxVendas(silencioso = true) {
    if (stageProcessandoOutbox || !sessao) return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return;

    const fila = stageLerOutboxVendas();
    if (!fila.length) return;

    stageProcessandoOutbox = true;
    let alterou = false;
    try {
        for (const item of fila.slice(0, 5)) {
            if (!item || !item.venda || !item.uuid) continue;
            try {
                const estado = await stageEnviarPendenteRobusto(item.venda);
                if (estado && estado.ok && estado.estado !== 'NAO_ENCONTRADA') {
                    stageRemoverOutboxVenda(item.uuid);
                    alterou = true;
                }
            } catch (e) {
                const atual = stageLerOutboxVendas();
                const i = atual.findIndex(x => x && String(x.uuid) === String(item.uuid));
                if (i >= 0) {
                    atual[i].tentativas = Number(atual[i].tentativas || 0) + 1;
                    atual[i].ultimoErro = e && e.message ? e.message : String(e);
                    atual[i].ultimaTentativa = Date.now();
                    stageFilaVendasMem = atual;
                    stageIdbSalvar({ id: 'venda:' + item.uuid, tipo: 'venda', uuid: item.uuid, venda: item.venda, criadoEm: atual[i].criadoEm || Date.now(), tentativas: atual[i].tentativas, ultimoErro: atual[i].ultimoErro || '', ultimaTentativa: atual[i].ultimaTentativa }).catch(()=>{});
                }
                if (!silencioso) console.warn('Venda permanece na fila local:', e);
                break;
            }
        }
    } finally {
        stageProcessandoOutbox = false;
    }

    if (alterou) {
        stageInvalidarCacheRede();
        stageMarcarSyncNecessaria('operacional');
    }

    if (stageLerOutboxVendas().length) {
        stageAgendarOutbox(10000);
    }
}


async function stageConfirmarExclusaoServidor(uuid) {
    const estado = await stageConsultarVendaServidor(uuid, {
        retries: 0,
        silencioso: true,
        timeoutMs: 4500
    });
    return !!(estado && estado.ok && estado.estado === 'NAO_ENCONTRADA');
}

async function stageProcessarOutboxExclusoes() {
    if (stageProcessandoExclusoes || !sessao) return false;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return false;

    const fila = stageLerOutboxExclusoes();
    if (!fila.length) return true;

    stageProcessandoExclusoes = true;
    stageEntrarMutacao();

    let alterou = false;

    try {
        for (const item of fila.slice(0, 4)) {
            const uuid = String(item && item.uuid || '').trim();
            if (!uuid) continue;

            if (await stageConfirmarExclusaoServidor(uuid)) {
                stageRemoverOutboxExclusao(uuid);
                alterou = true;
                continue;
            }

            // A exclusão é idempotente. Se a resposta do Apps Script demorar,
            // esta mesma operação pode ser reenviada sem risco de duplicidade.
            stagePostSemResposta('excluirVenda', { uuid }, 8000).catch(e => {
                console.warn('POST de exclusão aguardará nova tentativa:', e);
            });

            await stageDormir(350);

            if (await stageConfirmarExclusaoServidor(uuid)) {
                stageRemoverOutboxExclusao(uuid);
                alterou = true;
            } else {
                const atual = stageLerOutboxExclusoes();
                const pos = atual.findIndex(x => x && String(x.uuid) === uuid);
                if (pos !== -1) {
                    atual[pos].tentativas = Number(atual[pos].tentativas || 0) + 1;
                    atual[pos].ultimaTentativa = Date.now();
                    stageFilaExclusoesMem = atual;
                    stageIdbSalvar({ id: 'exclusao:' + uuid, tipo: 'exclusao', uuid, criadoEm: atual[pos].criadoEm || Date.now(), tentativas: atual[pos].tentativas, ultimoErro: atual[pos].ultimoErro || '', ultimaTentativa: atual[pos].ultimaTentativa }).catch(()=>{});
                }
            }
        }
    } finally {
        stageSairMutacao();
        stageProcessandoExclusoes = false;
    }

    if (alterou) { stageInvalidarCacheRede(); stageMarcarSyncNecessaria('operacional'); }
    if (stageLerOutboxExclusoes().length) stageAgendarExclusoes(9000);

    return true;
}

function stageVendaPertenceUsuario(venda, usuario) {
    if (!venda || !usuario) return false;
    if (Number(venda.vendedor_id) && Number(usuario.id) && Number(venda.vendedor_id) === Number(usuario.id)) return true;
    const nomeVenda = stageNormalizarTexto(venda.vendedorNome || '');
    const nomeUsuario = stageNormalizarTexto(usuario.nome || '');
    return !!nomeVenda && !!nomeUsuario && nomeVenda === nomeUsuario;
}

function stageVendaPertenceSessao(venda) {
    if (!sessao) return false;
    return stageVendaPertenceUsuario(venda, sessao);
}

function getStatusBadge(status) {
    return DB.statusFlags.find(f => f.nome === status) || { cor: '#ffa502' };
}

function ensureStageBadgeStyles() {
    if (document.getElementById('stage-badge-styles')) return;
    const style = document.createElement('style');
    style.id = 'stage-badge-styles';
    style.textContent = '' +
        '@keyframes stage-fire-glow {' +
            '0% { box-shadow: 0 0 10px #ff4500, 0 0 20px #ff8c00, 0 0 30px #ff4500; transform: rotate(-8deg) scale(1); }' +
            '50% { box-shadow: 0 0 20px #ff6347, 0 0 40px #ff4500, 0 0 60px #ff6347; transform: rotate(-5deg) scale(1.08); }' +
            '100% { box-shadow: 0 0 10px #ff4500, 0 0 20px #ff8c00, 0 0 30px #ff4500; transform: rotate(-8deg) scale(1); }' +
        '}' +
        '.stage-new-badge {' +
            'display: inline-flex;' +
            'align-items: center;' +
            'justify-content: center;' +
            'min-width: 54px;' +
            'height: 24px;' +
            'padding: 0 10px;' +
            'border-radius: 999px;' +
            'background: linear-gradient(135deg,#ff8c00,#ff4500);' +
            'color: #fff;' +
            'font-weight: 800;' +
            'font-size: 11px;' +
            'text-transform: uppercase;' +
            'transform: rotate(-8deg);' +
            'text-shadow: 0 0 10px #fff, 0 0 20px #ff4500;' +
            'animation: stage-fire-glow 1.2s ease-in-out infinite;' +
        '}' +
        '@keyframes stage-bonus-pulse {' +
            '0%,100%{transform:scale(1);box-shadow:0 0 20px rgba(255,100,0,0.7);}' +
            '50%{transform:scale(1.1);box-shadow:0 0 35px rgba(255,80,0,1);}' +
        '}' +
        '.stage-bonus-widget {' +
            'position:fixed; bottom:22px; right:22px; width:80px; height:80px; border-radius:50%;' +
            'background: radial-gradient(circle at top left,#ffd700,#ff4500);' +
            'color:#fff; display:flex; align-items:center; justify-content:center; text-align:center;' +
            'line-height:1.2; font-size:11px; font-weight:900;' +
            'box-shadow:0 0 35px rgba(255,100,0,0.9); cursor:pointer; z-index:9999;' +
            'animation: stage-bonus-pulse 1.4s ease-in-out infinite;' +
        '}' +
        '.stage-bonus-widget:hover { transform:scale(1.12); }' +
        '.stage-bonus-modal-overlay {' +
            'position:fixed; top:0; left:0; right:0; bottom:0; background:rgba(0,0,0,0.8);' +
            'display:flex; align-items:center; justify-content:center; z-index:10000;' +
        '}' +
        '.stage-bonus-modal {' +
            'width: min(500px, calc(100vw - 30px)); border-radius:32px;' +
            'background:linear-gradient(145deg,#1a1f2b,#0d0f14); padding:25px 20px;' +
            'box-shadow:0 0 60px rgba(255,100,0,0.5); color:#fff; text-align:center; position:relative;' +
            'border: 1px solid rgba(255,140,0,0.3);' +
        '}' +
        '.stage-bonus-modal h2 { margin:0 0 10px; font-size:26px; color:#ffd700; }' +
        '.stage-bonus-modal p { margin:8px 0; font-size:14px; color:#ddd; }' +
        '.stage-bonus-modal .stage-prize {' +
            'margin:15px auto; padding:15px; border-radius:20px;' +
            'background:rgba(255,255,255,0.05); border:1px solid rgba(255,255,255,0.1);' +
            'font-size:14px; color:#ffd700; font-weight:700; text-align:left;' +
        '}' +
        '.stage-bonus-modal .stage-prize strong { color:#fff; }' +
        '.stage-bonus-modal .stage-close-btn {' +
            'margin-top:18px; padding:10px 20px; border:none; border-radius:30px;' +
            'background:#ff5722; color:#fff; font-weight:700; cursor:pointer;' +
            'font-size:14px;' +
        '}';
    document.head.appendChild(style);
}

function isPromocaoAtiva(promocao) {
    if (!promocao) return false;
    const agora = new Date();
    const inicio = new Date(promocao.inicio);
    const fim = new Date(promocao.fim);
    return promocao.ativa && agora >= inicio && agora <= fim;
}

function renderBonusAtivoWidget() {
    ensureStageBadgeStyles();
    const ativo = DB.promocoes.some(p => isPromocaoAtiva(p));
    let widget = document.getElementById('stage-bonus-ativo-widget');
    if (!sessao || sessao.tipo !== 'vendedor' || !ativo) {
        if (widget) widget.remove();
        return;
    }
    if (!widget) {
        widget = document.createElement('div');
        widget.id = 'stage-bonus-ativo-widget';
        widget.className = 'stage-bonus-widget';
        widget.title = 'Bônus ativo';
        widget.onclick = mostrarModalBonusAtivo;
        document.body.appendChild(widget);
    }
    widget.innerHTML = '🔥<br>BÔNUS<br>ATIVO';
}

function mostrarModalBonusAtivo() {
    ensureStageBadgeStyles();
    const ativa = DB.promocoes.filter(p => isPromocaoAtiva(p));
    if (!ativa.length) return;
    const existente = document.getElementById('stage-bonus-modal-overlay');
    if (existente) return;
    const overlay = document.createElement('div');
    overlay.id = 'stage-bonus-modal-overlay';
    overlay.className = 'stage-bonus-modal-overlay';
    
    const styleEl = document.createElement('style');
    styleEl.textContent = '' +
        '@keyframes stage-prize-blink {' +
            '0%,100% { opacity:1; transform:scale(1); text-shadow:0 0 10px #ffd700,0 0 20px #ff8c00,0 0 40px #ff4500; }' +
            '50% { opacity:0.5; transform:scale(1.1); text-shadow:0 0 25px #fff,0 0 50px #ffd700,0 0 90px #ff4500; }' +
        '}' +
        '.stage-prize-blink {' +
            'display:inline-block;' +
            'animation: stage-prize-blink 0.8s ease-in-out infinite;' +
            'font-size:28px !important;' +
            'font-weight:900 !important;' +
            'color:#ffd700 !important;' +
            'padding:12px 24px;' +
            'border-radius:16px;' +
            'background:rgba(255,215,0,0.15);' +
            'border:2px solid rgba(255,215,0,0.5);' +
            'margin-top:10px;' +
            'letter-spacing:1px;' +
        '}';
    overlay.appendChild(styleEl);
    
    overlay.innerHTML += '<div class="stage-bonus-modal">' +
        '<h2>🔥 Bônus Ativo!</h2>' +
        '<p>Temos ' + ativa.length + ' ' + (ativa.length === 1 ? 'promoção' : 'promoções') + ' ativa' + (ativa.length > 1 ? 's' : '') + '. Confira os detalhes:</p>' +
        ativa.map(function(p) {
            return '<div class="stage-prize" style="margin-bottom:12px;">' +
                '<div style="font-size:14px;">📌 <strong>' + p.tipo.toUpperCase() + '</strong></div>' +
                (p.descricao ? '<div style="font-size:13px;color:#ddd;margin-top:4px;font-style:italic;">📝 ' + p.descricao + '</div>' : '') +
                '<div style="font-size:13px;margin-top:4px;">🎯 Meta: <strong>' + p.quantidade + '</strong></div>' +
                '<div style="font-size:13px;">📅 Período: <strong>' + new Date(p.inicio).toLocaleDateString('pt-BR') + ' → ' + new Date(p.fim).toLocaleDateString('pt-BR') + '</strong></div>' +
                '<div class="stage-prize-blink">🏆 ' + p.premio + '</div>' +
                '</div>';
        }).join('') +
        '<p style="color:#ffddb3; font-size:13px;margin-top:10px;">Continue vendendo para garantir seu prêmio!</p>' +
        '<button class="stage-close-btn" onclick="fecharModalBonusAtivo()">Entendido!</button>' +
        '</div>';
    overlay.onclick = function(e) { if (e.target === overlay) fecharModalBonusAtivo(); };
    document.body.appendChild(overlay);
}

function fecharModalBonusAtivo() {
    const overlay = document.getElementById('stage-bonus-modal-overlay');
    if (overlay) overlay.remove();
}

// ===== CONTROLE DE DATA NA VENDA =====
function toggleDataVenda(evt) {
    const checkAtual = document.getElementById('checkDataAtual');
    const checkNova = document.getElementById('checkNovaData');
    const inputNovaData = document.getElementById('inputNovaData');
    if (!checkAtual || !checkNova || !inputNovaData) return;

    const eventoSeguro = evt || ((typeof window !== 'undefined' && window.event) ? window.event : null);
    const alvo = eventoSeguro && eventoSeguro.target ? eventoSeguro.target : document.activeElement;

    if (checkAtual.checked && checkNova.checked) {
        if (alvo === checkAtual) {
            checkNova.checked = false;
            inputNovaData.style.display = 'none';
            inputNovaData.value = '';
        } else {
            checkAtual.checked = false;
            inputNovaData.style.display = 'block';
            inputNovaData.focus();
        }
    } else if (checkAtual.checked) {
        checkNova.checked = false;
        inputNovaData.style.display = 'none';
        inputNovaData.value = '';
    } else if (checkNova.checked) {
        checkAtual.checked = false;
        inputNovaData.style.display = 'block';
        inputNovaData.focus();
    } else {
        checkAtual.checked = true;
        inputNovaData.style.display = 'none';
        inputNovaData.value = '';
    }
}

function atualizarDataVenda() {
    const inputNovaData = document.getElementById('inputNovaData');
    if (inputNovaData.value) {
        const [ano, mes, dia] = inputNovaData.value.split('-');
        console.log('📅 Data selecionada:', `${dia}/${mes}/${ano}`);
    }
}

function obterDataVenda() {
    const checkAtual = document.getElementById('checkDataAtual');
    if (checkAtual && checkAtual.checked) {
        return hojeBR();
    }
    const inputNovaData = document.getElementById('inputNovaData');
    if (inputNovaData && inputNovaData.value) {
        const [ano, mes, dia] = inputNovaData.value.split('-');
        return `${dia}/${mes}/${ano}`;
    }
    return hojeBR();
}

// ===== SINCRONIZAÇÕES GLOBAIS =====
// O servidor mantém duas versões leves: operacional (PENDENTES/VENDAS) e
// configuração. Cada PC pergunta apenas a versão; dados completos só são baixados se mudou.
const STAGE_SYNC_LOCAL = {
    operacional: null,
    configuracao: null,
    ultimoSnapshotCompleto: 0,
    ultimoConfigSnapshot: 0,
    ultimoCheck: 0,
    checkEmAndamento: null
};

function stageAplicarConfiguracoesSnapshot(cfg) {
    if (!cfg || typeof cfg !== 'object') return false;

    if (Array.isArray(cfg.usuarios)) {
        DB.usuarios = cfg.usuarios.filter(u => u && String(u.usuario || '').trim()).map(u => ({
            id: Number(u.id) || u.id,
            nome: u.nome || u.usuario || '',
            usuario: u.usuario || '',
            senha: '',
            email: u.email || '',
            categoria: u.categoria || 'vendedor',
            tipo: u.categoria || 'vendedor',
            ativo: String(u.status || '').trim().toUpperCase() === 'LIBERADO',
            deletedAt: null,
            equipe: u.equipe || 'Geral'
        }));
    }
    if (Array.isArray(cfg.statusFlags)) DB.statusFlags = cfg.statusFlags.map(f => ({ id: f.id, nome: f.nome, cor: f.cor }));
    if (cfg.metasVendas) {
        DB.metas.diariaVendas = Number(cfg.metasVendas.diariaVendas) || 10;
        DB.metas.quinzenalVendas = Number(cfg.metasVendas.quinzenalVendas) || 75;
        DB.metas.mensalVendas = Number(cfg.metasVendas.mensalVendas) || 150;
        DB.metas.diariaEmpresa = Number(cfg.metasVendas.diariaEmpresa) || DB.metas.diariaVendas;
        DB.metas.quinzenalEmpresa = Number(cfg.metasVendas.quinzenalEmpresa) || DB.metas.quinzenalVendas;
        DB.metas.mensalEmpresa = Number(cfg.metasVendas.mensalEmpresa) || DB.metas.mensalVendas;
    }
    if (Array.isArray(cfg.produtos)) DB.produtos = cfg.produtos.map(p => ({ id: p.id, nome: p.nome }));
    if (Array.isArray(cfg.metasProdutos)) {
        DB.metas.produtos = cfg.metasProdutos.filter(m => m.tipo === 'vendedor').map(m => ({ id:m.id, produto:m.produto, diaria:m.diaria, quinzenal:m.quinzenal, mensal:m.mensal }));
        DB.metas.produtosEmpresa = cfg.metasProdutos.filter(m => m.tipo === 'empresa').map(m => ({ id:m.id, produto:m.produto, diaria:m.diaria, quinzenal:m.quinzenal, mensal:m.mensal }));
    }
    if (cfg.opcoesVenda) {
        DB.opcoesVenda.velocidades = Array.isArray(cfg.opcoesVenda.velocidades) ? cfg.opcoesVenda.velocidades : [];
        DB.opcoesVenda.formasPagamento = Array.isArray(cfg.opcoesVenda.formasPagamento) ? cfg.opcoesVenda.formasPagamento : [];
        DB.opcoesVenda.valores = Array.isArray(cfg.opcoesVenda.valores) ? cfg.opcoesVenda.valores : [];
    }
    if (Array.isArray(cfg.metasInstalacoes)) {
        DB.metas.instalacoes = cfg.metasInstalacoes.filter(m => m.tipo === 'vendedor');
        DB.metas.instalacoesEmpresa = cfg.metasInstalacoes.filter(m => m.tipo === 'empresa');
    }
    if (Array.isArray(cfg.promocoes)) DB.promocoes = cfg.promocoes;

    salvarDB(true);
    return true;
}

async function stageBootstrapServidor() {
    if (!sessao) return false;
    try {
        const resp = await fetchFromGS('bootstrap', {}, { cache:false, dedupe:true, retries:1, timeoutMs:18000 });
        if (!resp || resp.ok !== true) throw new Error((resp && resp.erro) || 'Bootstrap inválido');
        stageAplicarConfiguracoesSnapshot(resp.config || {});
        stageAplicarSnapshotOperacional({ pendentes: resp.pendentes || [], vendas: resp.vendas || [] });
        if (resp.versoes) {
            STAGE_SYNC_LOCAL.operacional = String(resp.versoes.operacional || '');
            STAGE_SYNC_LOCAL.configuracao = String(resp.versoes.configuracao || '');
        }
        STAGE_SYNC_LOCAL.ultimoSnapshotCompleto = Date.now();
        STAGE_SYNC_LOCAL.ultimoConfigSnapshot = Date.now();
        return true;
    } catch (e) {
        console.warn('Bootstrap do servidor falhou; mantendo somente cache visual até reconectar:', e);
        return false;
    }
}

async function stageSincronizarConfiguracoesSnapshot(force = false) {
    try {
        const resp = await fetchFromGS('snapshotConfiguracoes', {}, { cache:false, dedupe:!force, retries:1, timeoutMs:12000 });
        if (!resp || resp.ok !== true) throw new Error((resp && resp.erro) || 'Configuração inválida');
        stageAplicarConfiguracoesSnapshot(resp.config || {});
        if (resp.versoes) STAGE_SYNC_LOCAL.configuracao = String(resp.versoes.configuracao || '');
        STAGE_SYNC_LOCAL.ultimoConfigSnapshot = Date.now();
        return true;
    } catch (e) {
        console.warn('Sincronização de configurações:', e);
        return false;
    }
}

function stageMarcarSyncNecessaria(tipo) {
    if (tipo === 'configuracao') STAGE_SYNC_LOCAL.configuracao = null;
    else STAGE_SYNC_LOCAL.operacional = null;
}

async function stageSincronizarSeMudou(force = false) {
    if (!sessao) return false;
    if (!force && STAGE_SYNC_LOCAL.checkEmAndamento) return STAGE_SYNC_LOCAL.checkEmAndamento;

    const tarefa = (async () => {
        try {
            const estado = await fetchFromGS('syncState', {}, { cache:false, dedupe:true, retries:0, timeoutMs:6500 });
            if (!estado || estado.ok !== true) throw new Error((estado && estado.erro) || 'Estado de sincronização inválido');

            const versoes = estado.versoes || {};
            const opRemota = String(versoes.operacional || '');
            const cfgRemota = String(versoes.configuracao || '');
            const seguranca = (Date.now() - STAGE_SYNC_LOCAL.ultimoSnapshotCompleto) > 120000;
            const segurancaConfig = (Date.now() - STAGE_SYNC_LOCAL.ultimoConfigSnapshot) > 300000;

            const tarefas = [];
            if (force || seguranca || !STAGE_SYNC_LOCAL.operacional || STAGE_SYNC_LOCAL.operacional !== opRemota) {
                tarefas.push(sincronizarOperacionalDaNuvem(true));
            }
            if (force || segurancaConfig || !STAGE_SYNC_LOCAL.configuracao || STAGE_SYNC_LOCAL.configuracao !== cfgRemota) {
                tarefas.push(stageSincronizarConfiguracoesSnapshot(true));
            }

            if (tarefas.length) await Promise.allSettled(tarefas);
            if (!tarefas.length) {
                STAGE_SYNC_LOCAL.operacional = opRemota;
                STAGE_SYNC_LOCAL.configuracao = cfgRemota;
            }
            STAGE_SYNC_LOCAL.ultimoCheck = Date.now();
            return true;
        } catch (e) {
            console.warn('Check leve de sincronização:', e);
            return false;
        }
    })();

    if (!force) STAGE_SYNC_LOCAL.checkEmAndamento = tarefa;
    try { return await tarefa; }
    finally { if (!force && STAGE_SYNC_LOCAL.checkEmAndamento === tarefa) STAGE_SYNC_LOCAL.checkEmAndamento = null; }
}

async function sincronizarUsuariosDaNuvem(force = false) {
    const agora = Date.now();
    if (!force && CACHE_SYNC['usuarios'] && (agora - CACHE_SYNC['usuarios']) < CACHE_DURATION) return;
    if (!force && CACHE_SYNC['usuariosErro'] && (agora - CACHE_SYNC['usuariosErro']) < 20000) return;

    try {
        const resp = await fetchFromGS('listarUsuarios', {}, {
            cache: !force,
            dedupe: true,
            retries: 1,
            timeoutMs: 18000
        });

        if (!resp || !Array.isArray(resp.usuarios)) {
            throw new Error((resp && resp.erro) || 'Resposta inválida ao listar usuários');
        }

        const usuariosValidos = resp.usuarios.filter(u => u && String(u.usuario || '').trim());
        const usuariosDaNuvem = usuariosValidos.map(u => String(u.usuario).trim().toUpperCase());

        // Mantém apenas usuários realmente existentes na nuvem, preservando itens
        // marcados localmente como deletedAt até a próxima limpeza normal do CRM.
        DB.usuarios = (DB.usuarios || []).filter(u => {
            if (!u) return false;
            if (u.deletedAt) return true;
            return usuariosDaNuvem.includes(String(u.usuario || '').trim().toUpperCase());
        });

        usuariosValidos.forEach(uSheet => {
            const login = String(uSheet.usuario || '').trim();
            const loginUpper = login.toUpperCase();
            const existente = DB.usuarios.find(u =>
                u && !u.deletedAt && String(u.usuario || '').trim().toUpperCase() === loginUpper
            );

            const idServidor = Number(uSheet.id);

            if (existente) {
                if (Number.isFinite(idServidor) && idServidor > 0) existente.id = idServidor;
                existente.nome = uSheet.nome || existente.nome || login;
                existente.email = uSheet.email || '';
                existente.categoria = uSheet.categoria || existente.categoria || 'vendedor';
                existente.tipo = uSheet.categoria || existente.tipo || 'vendedor';
                existente.ativo = String(uSheet.status || '').trim().toUpperCase() === 'LIBERADO';
                existente.equipe = uSheet.equipe || existente.equipe || 'Geral';
                // Nunca preenche senha local a partir da nuvem.
                existente.senha = '';
            } else {
                DB.usuarios.push({
                    id: (Number.isFinite(idServidor) && idServidor > 0) ? idServidor : (Date.now() + Math.random()),
                    nome: uSheet.nome || login,
                    usuario: login,
                    senha: '',
                    email: uSheet.email || '',
                    categoria: uSheet.categoria || 'vendedor',
                    tipo: uSheet.categoria || 'vendedor',
                    ativo: String(uSheet.status || '').trim().toUpperCase() === 'LIBERADO',
                    deletedAt: null,
                    equipe: uSheet.equipe || 'Geral'
                });
            }
        });

        salvarDB();
        CACHE_SYNC['usuarios'] = Date.now();
        delete CACHE_SYNC['usuariosErro'];

        if (document.getElementById('secao-cadastro') && document.getElementById('secao-cadastro').classList.contains('section-active')) {
            carregarUsuarios();
        }

    } catch (e) {
        CACHE_SYNC['usuariosErro'] = Date.now();
        console.error('❌ Erro ao sincronizar usuários da nuvem:', e);
        if (force) throw e;
    }
}

async function sincronizarStatusFlagsDaNuvem() {
  try {
    const resp = await fetchFromGS('listarStatusFlags');
    if (resp && Array.isArray(resp.flags)) {
      DB.statusFlags = resp.flags.map(f => ({ id: f.id, nome: f.nome, cor: f.cor }));
      const padroes = [
        { id:'local-pendente', nome:'Pendente', cor:'#ffa502' },
        { id:'local-aprovado', nome:'Aprovado', cor:'#2ed573' },
        { id:'local-cancelado', nome:'Cancelado', cor:'#ff4757' }
      ];
      padroes.forEach(p=>{ if(!DB.statusFlags.find(f=>f.nome===p.nome)) DB.statusFlags.push(p); });
      salvarDB();
    }
  } catch (e) { console.warn('Erro ao sincronizar flags:', e); }
}

async function sincronizarMetasVendas() {
  if (CACHE_SYNC['metasVendas'] && (Date.now() - CACHE_SYNC['metasVendas']) < CACHE_DURATION) return;
  try {
    const resp = await fetchFromGS('listarMetasVendas');
    if (resp && resp.metas) {
      DB.metas.diariaVendas = resp.metas.diariaVendas || 10;
      DB.metas.quinzenalVendas = resp.metas.quinzenalVendas || 75;
      DB.metas.mensalVendas = resp.metas.mensalVendas || 150;
      DB.metas.diariaEmpresa = resp.metas.diariaEmpresa || DB.metas.diariaVendas;
      DB.metas.quinzenalEmpresa = resp.metas.quinzenalEmpresa || DB.metas.quinzenalVendas;
      DB.metas.mensalEmpresa = resp.metas.mensalEmpresa || DB.metas.mensalVendas;
      salvarDB();
      CACHE_SYNC['metasVendas'] = Date.now();
    }
  } catch (e) { console.warn('Erro ao sincronizar metas de vendas:', e); }
}

async function sincronizarProdutos() {
  if (CACHE_SYNC['produtos'] && (Date.now() - CACHE_SYNC['produtos']) < CACHE_DURATION) return;
  try {
    const resp = await fetchFromGS('listarProdutos');
    if (resp && resp.produtos) {
      DB.produtos = resp.produtos.map(p => ({ id: p.id, nome: p.nome }));
      salvarDB();
      CACHE_SYNC['produtos'] = Date.now();
    }
  } catch (e) { console.warn('Erro ao sincronizar produtos:', e); }
}

async function sincronizarMetasProdutos() {
  try {
    const resp = await fetchFromGS('listarMetasProdutos');
    if (resp && resp.metas) {
      DB.metas.produtos = resp.metas.filter(m => m.tipo === 'vendedor').map(m => ({ id: m.id, produto: m.produto, diaria: m.diaria, quinzenal: m.quinzenal, mensal: m.mensal }));
      DB.metas.produtosEmpresa = resp.metas.filter(m => m.tipo === 'empresa').map(m => ({ id: m.id, produto: m.produto, diaria: m.diaria, quinzenal: m.quinzenal, mensal: m.mensal }));
      salvarDB();
    }
  } catch (e) { console.warn('Erro ao sincronizar metas de produtos:', e); }
}

async function sincronizarOpcoesVenda() {
  if (CACHE_SYNC['opcoesVenda'] && (Date.now() - CACHE_SYNC['opcoesVenda']) < CACHE_DURATION) return;
  try {
    const resp = await fetchFromGS('listarOpcoesVenda');
    if (resp && resp.opcoes) {
      DB.opcoesVenda.velocidades = resp.opcoes.velocidades || [];
      DB.opcoesVenda.formasPagamento = resp.opcoes.formasPagamento || [];
      DB.opcoesVenda.valores = resp.opcoes.valores || [];
      salvarDB();
      CACHE_SYNC['opcoesVenda'] = Date.now();
    }
  } catch (e) { console.warn('Erro ao sincronizar opções de venda:', e); }
}

async function sincronizarMetasInstalacoes() {
  try {
    const resp = await fetchFromGS('listarMetasInstalacoes');
    if (resp && resp.metas) {
      DB.metas.instalacoes = resp.metas.filter(m => m.tipo === 'vendedor').map(m => ({ id: m.id, tipo: m.tipo, entidade: m.entidade, entidadeId: m.entidadeId, diaria: m.diaria, quinzenal: m.quinzenal, mensal: m.mensal }));
      DB.metas.instalacoesEmpresa = resp.metas.filter(m => m.tipo === 'empresa').map(m => ({ id: m.id, tipo: m.tipo, entidade: m.entidade, entidadeId: m.entidadeId, diaria: m.diaria, quinzenal: m.quinzenal, mensal: m.mensal }));
      salvarDB();
    }
  } catch (e) { console.warn('Erro ao sincronizar metas de instalações:', e); }
}

async function sincronizarPromocoes() {
  try {
    const resp = await fetchFromGS('listarPromocoes');
    if (resp && resp.promocoes) {
      DB.promocoes = resp.promocoes;
      salvarDB();
    }
  } catch (e) { console.warn('Erro ao sincronizar promoções:', e); }
}

// ===== SINCRONIZAÇÃO OPERACIONAL ATÔMICA =====
// PENDENTES + VENDAS chegam na MESMA resposta. Isso evita a corrida em que
// uma leitura antiga de VENDAS podia sobrescrever uma aprovação recém-feita.
let stageOperacionalEmAndamento = null;

function stageMapearPendenteNuvem(p) {
    const original = DB.ativacoes.find(old => String(old.id) === String(p.UUID));
    return {
        id: p.UUID,
        nomeCompleto: p.Cliente || '',
        cpf: p.CPF || '',
        dataNasc: p['Data Nasc.'] ? formatarBR(p['Data Nasc.']) : '',
        nomeMae: p['Nome da Mãe'] || '',
        rg: p.RG || '',
        orgaoExpeditor: p['Órgão Exp.'] || '',
        dataExpedicao: p['Data Exp.'] ? formatarBR(p['Data Exp.']) : '',
        email: p.Email || '',
        telefone1: p['Tel 1'] || '',
        telefone2: p['Tel 2'] || '',
        cep: p.CEP || '',
        logradouro: p.Logradouro || '',
        numero: p['N°'] || '',
        complemento: p.Complemento || '',
        bairro: p.Bairro || '',
        uf: p.Estado || '',
        cidade: p.Cidade || '',
        pontoReferencia: p['Ponto Ref.'] || '',
        produto: p.Plano || '',
        plano: p.Plano || '',
        velocidade: p.Velocidade || '',
        valor: p.Valor || '',
        vencimento: p.Vencimento || '',
        formaPagamento: p.Pagamento || '',
        hp: p.HP || '',
        viabilidade: p.Viabilidade || '',
        planoTipo: p['Plano Tipo'] || '',
        tipoAprovacao: p['Tipo Aprov.'] || '',
        status: p.Status || 'Pendente',
        vendedorNome: p.Vendedor || '',
        vendedor_id: p.VendedorId ? parseInt(p.VendedorId) : null,
        data: p.DataVenda ? formatarBR(p.DataVenda) : hojeBR(),
        observacao: p.Observacao || '',
        finalizada: false,
        tratandoPor: p.TratandoPor || null,
        contrato: p.Contrato || '',
        infoData: p.DataInstalacao || '',
        infoPeriodo: p.PeriodoInstalacao || '',
        dataCriacao: p.DataCriacao || '',
        createdAt: stageNormalizarTimestamp(p.CreatedAt, p.DataVenda || p.DataCriacao || '') || Date.now(),
        newBadge: original ? (original.newBadge || false) : true,
        origemVenda: p['Origem da Venda'] || '',
        _syncPendente: false
    };
}

function stageMapearVendaAprovadaNuvem(v) {
    return {
        id: v.UUID || ('legacy-' + String(v.CPF || '') + '-' + String(v.Contrato || '') + '-' + String(v.Cliente || '')),
        nomeCompleto: v.Cliente || '',
        cpf: v.CPF || '',
        dataNasc: v['Data Nasc.'] ? formatarBR(v['Data Nasc.']) : '',
        nomeMae: v['Nome da Mãe'] || '',
        rg: v.RG || '',
        orgaoExpeditor: v['Órgão Exp.'] || '',
        dataExpedicao: v['Data Exp.'] ? formatarBR(v['Data Exp.']) : '',
        email: v.Email || '',
        telefone1: v['Tel 1'] || '',
        telefone2: v['Tel 2'] || '',
        cep: v.CEP || '',
        logradouro: v.Logradouro || '',
        numero: v['N°'] || '',
        complemento: v.Complemento || '',
        bairro: v.Bairro || '',
        uf: v.Estado || '',
        cidade: v.Cidade || '',
        pontoReferencia: v['Ponto Ref.'] || '',
        produto: v.Plano || '',
        plano: v.Plano || '',
        velocidade: v.Velocidade || '',
        valor: v['Valor (R$)'] || '0',
        vencimento: v.Vencimento || '',
        formaPagamento: v.Pagamento || '',
        hp: v.HP || '',
        viabilidade: v.Viabilidade || '',
        planoTipo: v['Plano Tipo'] || '',
        tipoAprovacao: v['Tipo Aprov.'] || '',
        contrato: v.Contrato || '',
        infoData: v['Data Inst.'] || '',
        infoPeriodo: v['Período Inst.'] || '',
        status: 'Aprovado',
        vendedorNome: v.Vendedor || '',
        vendedor_id: v.VendedorId ? parseInt(v.VendedorId) : null,
        data: v['Data Aprovação'] ? formatarBR(v['Data Aprovação']) : '',
        finalizada: true,
        instalacaoStatus: v.Instalação || 'Aguardando',
        dataCriacao: v.DataCriacao || '',
        observacao: v.Observacao || '',
        ativadoPor: v['ATIVADO POR'] || v['AtivadoPor'] || '',
        createdAt: stageNormalizarTimestamp(v.CreatedAt, v['Data Aprovação'] || ''),
        origemVenda: v['Origem da Venda'] || '',
        _syncPendente: false
    };
}

function stageAplicarSnapshotOperacional(resp) {
    const pendentesRaw = Array.isArray(resp && resp.pendentes) ? resp.pendentes : [];
    const vendasRaw = Array.isArray(resp && resp.vendas) ? resp.vendas : [];

    const pendentesNuvem = stageFiltrarExclusoesPendentes(
        pendentesRaw.map(stageMapearPendenteNuvem)
    );
    const aprovadasNuvem = stageFiltrarExclusoesPendentes(
        stageDeduplicarVendas(vendasRaw)
    ).map(stageMapearVendaAprovadaNuvem);

    const idsServidor = new Set([
        ...pendentesNuvem.map(x => String(x.id || '')),
        ...aprovadasNuvem.map(x => String(x.id || ''))
    ]);

    // Se a internet caiu exatamente no envio, a venda permanece visível para o
    // vendedor até o servidor confirmar. Nunca some do CRM por causa de timeout.
    const outboxLocais = stageLerOutboxVendas()
        .filter(item => item && item.venda && item.uuid && !idsServidor.has(String(item.uuid)))
        .map(item => ({
            ...item.venda,
            id: item.uuid,
            status: 'Pendente',
            finalizada: false,
            _syncPendente: true,
            newBadge: false
        }));

    // A nuvem sempre vence. Aprovadas entram primeiro para que um registro já
    // aprovado não seja mascarado por uma cópia pendente antiga.
    DB.ativacoes = stageDeduplicarVendas([
        ...aprovadasNuvem,
        ...pendentesNuvem,
        ...outboxLocais
    ]);
    DB.ativacoes.sort((a, b) => stageOrdemVenda(b) - stageOrdemVenda(a));
    salvarDB();

    if (sessao && sessao.tipo === 'admin') {
        let idsNotificados = [];
        try {
            const raw = sessionStorage.getItem('stage_notificados_pendentes');
            idsNotificados = raw ? JSON.parse(raw) : [];
            if (!Array.isArray(idsNotificados)) idsNotificados = [];
        } catch (_) { idsNotificados = []; }

        const uuidsAtuais = pendentesNuvem.map(p => p.id).filter(Boolean);
        const uuidsNovos = uuidsAtuais.filter(uuid => !idsNotificados.includes(uuid));
        if (uuidsNovos.length > 0) {
            tocarAlerta();
            mostrarModalNovaVenda();
            idsNotificados.push(...uuidsNovos);
            try { sessionStorage.setItem('stage_notificados_pendentes', JSON.stringify(idsNotificados)); } catch (_) {}
        }
    }

    if (document.getElementById('secao-ativacoes') && document.getElementById('secao-ativacoes').classList.contains('section-active')) {
        carregarAtivacoes();
    }
    if (document.getElementById('secao-vendasAprovadas') && document.getElementById('secao-vendasAprovadas').classList.contains('section-active')) {
        carregarVendasAprovadas();
    }
    if (sessao && sessao.tipo === 'vendedor') {
        if (document.getElementById('secao-controleVendas') && document.getElementById('secao-controleVendas').classList.contains('section-active')) carregarControleVendas();
        if (document.getElementById('secao-instalacoes') && document.getElementById('secao-instalacoes').classList.contains('section-active')) carregarInstalacoes();
    }

    return true;
}

async function sincronizarOperacionalDaNuvem(force = false) {
    if (!sessao) return false;
    if (!force && stageOperacionalEmAndamento) return stageOperacionalEmAndamento;

    const tarefa = (async () => {
        // Uma resposta iniciada antes de qualquer gravação posterior nunca pode
        // sobrescrever o estado mais novo. O epoch é capturado por requisição.
        const epochInicio = STAGE_REDE_EPOCH;
        try {
            const resp = await fetchFromGS('snapshotOperacional', {}, {
                cache: false,
                dedupe: !force,
                retries: 1,
                timeoutMs: 18000
            });

            if (!resp || resp.ok === false || !Array.isArray(resp.pendentes) || !Array.isArray(resp.vendas)) {
                throw new Error((resp && resp.erro) || 'Snapshot operacional inválido.');
            }

            if (epochInicio !== STAGE_REDE_EPOCH) {
                console.log('Snapshot antigo ignorado: houve gravação enquanto ele estava em trânsito.');
                return false;
            }

            const aplicado = stageAplicarSnapshotOperacional(resp);
            if (resp.versoes) STAGE_SYNC_LOCAL.operacional = String(resp.versoes.operacional || '');
            STAGE_SYNC_LOCAL.ultimoSnapshotCompleto = Date.now();
            return aplicado;
        } catch (err) {
            console.warn('Erro ao sincronizar operação:', err);
            if (force) throw err;
            return false;
        }
    })();

    if (!force) stageOperacionalEmAndamento = tarefa;
    try {
        return await tarefa;
    } finally {
        if (!force && stageOperacionalEmAndamento === tarefa) stageOperacionalEmAndamento = null;
    }
}

async function buscarPendentesDaNuvem(force = false) {
    return sincronizarOperacionalDaNuvem(force);
}

async function buscarVendasAprovadasDaNuvem(force = false) {
    return sincronizarOperacionalDaNuvem(force);
}

// ===== SINCRONIZAÇÃO RÁPIDA DE VENDAS APROVADAS =====
// Não depende do snapshot completo. Ao abrir Vendas Aprovadas/Controle,
// busca somente as últimas linhas físicas de VENDAS e as mescla por UUID.
// Isso garante que uma aprovação recém-gravada apareça mesmo se um snapshot
// completo anterior tiver sofrido timeout.
let stageRecentesEmAndamento = null;

function stageMesclarVendasAprovadasRecentes(vendasRaw) {
    const recentes = stageFiltrarExclusoesPendentes(
        stageDeduplicarVendas(Array.isArray(vendasRaw) ? vendasRaw : [])
    ).map(stageMapearVendaAprovadaNuvem);

    const idsRecentes = new Set(recentes.map(v => String(v.id || '')));

    // Remove cópia pendente/local do mesmo UUID e preserva histórico que não
    // veio nessa janela recente.
    const restantes = DB.ativacoes.filter(v => !idsRecentes.has(String(v.id || '')));

    DB.ativacoes = stageDeduplicarVendas([
        ...recentes,
        ...restantes
    ]);

    DB.ativacoes.sort((a, b) => stageOrdemVenda(b) - stageOrdemVenda(a));
    salvarDB(true);
    return recentes.length;
}

async function sincronizarVendasRecentesDaNuvem(force = false) {
    if (!sessao) return false;
    if (!force && stageRecentesEmAndamento) return stageRecentesEmAndamento;

    const tarefa = (async () => {
        try {
            const resp = await fetchFromGS('listarVendasRecentes', { limite: 180 }, {
                cache: false,
                dedupe: !force,
                retries: 1,
                timeoutMs: 16000
            });

            if (!resp || resp.ok === false || !Array.isArray(resp.vendas)) {
                throw new Error((resp && resp.erro) || 'Resposta inválida ao buscar vendas recentes.');
            }

            stageMesclarVendasAprovadasRecentes(resp.vendas);
            return true;
        } catch (e) {
            console.warn('Sincronização rápida de vendas recentes:', e);
            return false;
        }
    })();

    if (!force) stageRecentesEmAndamento = tarefa;
    try {
        return await tarefa;
    } finally {
        if (!force && stageRecentesEmAndamento === tarefa) stageRecentesEmAndamento = null;
    }
}

function stageMesclarVendaAprovadaResposta(vendaRaw) {
    if (!vendaRaw || typeof vendaRaw !== 'object') return false;
    const venda = stageMapearVendaAprovadaNuvem(vendaRaw);
    const id = String(venda.id || '');
    if (!id) return false;

    DB.ativacoes = DB.ativacoes.filter(x => String(x.id || '') !== id);
    DB.ativacoes.unshift(venda);
    DB.ativacoes = stageDeduplicarVendas(DB.ativacoes);
    DB.ativacoes.sort((a, b) => stageOrdemVenda(b) - stageOrdemVenda(a));
    salvarDB(true);
    return true;
}

// ===== ATIVAÇÕES =====
function carregarAtivacoes(pagina) {
    if (!pagina) pagina = paginaAtualAtivacoes;
    const tabela = document.getElementById('tabelaAtivacoes');
    if (!tabela) return;
    let naoAprovadas = DB.ativacoes.filter(a => a.status !== 'Aprovado').reverse();
    const elBusca = document.getElementById('buscaAtivacao');
    const termo = elBusca ? elBusca.value.trim().toLowerCase() : '';
    if (termo) {
        naoAprovadas = naoAprovadas.filter(a => {
            const texto = (a.nomeCompleto + ' ' + a.produto + ' ' + a.vendedorNome + ' ' + a.status + ' ' + (a.tratandoPor || '')).toLowerCase();
            return texto.includes(termo);
        });
    }
    const total = naoAprovadas.length;
    const totalPaginas = Math.ceil(total / itensPorPagina);
    paginaAtualAtivacoes = Math.min(pagina, totalPaginas || 1);
    const inicio = (paginaAtualAtivacoes - 1) * itensPorPagina;
    const itensExibidos = naoAprovadas.slice(inicio, inicio + itensPorPagina);
    tabela.innerHTML = '';
    tabela.insertAdjacentHTML('beforeend', itensExibidos.map(a => {
        const idStr = String(a.id);
        const statusFlag = getStatusBadge(a.status);
        return '<tr>' +
            '<td>' + (a.newBadge ? '<span class="stage-new-badge" style="margin-right:8px;">🔥 NEW</span>' : '') + '<strong>' + (a.nomeCompleto || '—') + '</strong></td>' +
            '<td>' + (a.produto || a.plano || '—') + '</td>' +
            '<td>' + (a.vendedorNome || '—') + '</td>' +
            '<td><span style="color:' + statusFlag.cor + ';font-weight:600;">● ' + a.status + '</span></td>' +
            '<td><span style="font-size:12px;">' + (a.tratandoPor || '—') + '</span></td>' +
            '<td>' +
                '<button onclick="abrirModalAtivacao(\'' + idStr + '\')" class="btn-glass-sm" style="margin-right:4px;"><i class="fas fa-search"></i></button>' +
                '<button onclick="removerVenda(\'' + idStr + '\')" class="btn-glass-sm" style="background:rgba(255,71,87,0.2);border-color:#ff4757;color:#ff4757;"><i class="fas fa-trash"></i></button>' +
            '</td>' +
        '</tr>';
    }).join('') || '<tr><td colspan="6" style="text-align:center;padding:30px;">Nenhuma ativação pendente</td></tr>');
    atualizarControlesPaginacao('paginacaoAtivacoes', paginaAtualAtivacoes, totalPaginas, total);
}

function mudarPaginaAtivacoes(direcao) {
    if (direcao === 'anterior' && paginaAtualAtivacoes > 1) carregarAtivacoes(paginaAtualAtivacoes - 1);
    else if (direcao === 'proximo') {
        let naoAprovadas = DB.ativacoes.filter(a => a.status !== 'Aprovado');
        const totalPaginas = Math.ceil(naoAprovadas.length / itensPorPagina);
        if (paginaAtualAtivacoes < totalPaginas) carregarAtivacoes(paginaAtualAtivacoes + 1);
    }
}

function atualizarControlesPaginacao(idContainer, pagina, totalPaginas, totalItens) {
    const container = document.getElementById(idContainer);
    if (!container) return;
    const btnAnterior = container.querySelector('button:first-of-type');
    const btnProximo = container.querySelector('button:last-of-type');
    const info = container.querySelector('span');
    if (info) info.textContent = 'Página ' + pagina + ' de ' + (totalPaginas || 1) + ' (' + totalItens + ' itens)';
    if (btnAnterior) btnAnterior.disabled = pagina <= 1;
    if (btnProximo) btnProximo.disabled = pagina >= totalPaginas || totalPaginas === 0;
}

function filtrarAtivacoes() {
    clearTimeout(debounceTimer);
    debounceTimer = setTimeout(() => {
        paginaAtualAtivacoes = 1;
        carregarAtivacoes(1);
    }, 300);
}

// ===== MODAL ATIVAÇÃO =====
let stageTratandoHeartbeatTimer = null;

function stagePararTratandoHeartbeat() {
    if (stageTratandoHeartbeatTimer) {
        clearInterval(stageTratandoHeartbeatTimer);
        stageTratandoHeartbeatTimer = null;
    }
}

function stageIniciarTratandoHeartbeat(uuid) {
    stagePararTratandoHeartbeat();
    const id = String(uuid || '');
    if (!id) return;
    stageTratandoHeartbeatTimer = setInterval(async () => {
        if (!sessao || !vendaSendoVisualizada || String(vendaSendoVisualizada) !== id) {
            stagePararTratandoHeartbeat();
            return;
        }
        try {
            const resp = await fetchFromGS('atualizarTratando', { uuid: id, tratandoPor: sessao.nome }, {
                cache: false, dedupe: false, retries: 0, timeoutMs: 7000
            });
            if (resp && resp.ocupado) {
                stagePararTratandoHeartbeat();
                console.warn('Reserva da venda passou para outro usuário:', resp.tratandoPor);
            }
        } catch (e) {
            // Não fecha o formulário por uma falha transitória. A reserva possui TTL
            // no servidor e será renovada na próxima tentativa/conexão.
            console.warn('Heartbeat de tratamento:', e);
        }
    }, 90000);
}
async function stageReservarVendaSegundoPlano(a) {
    if (!a || !sessao) return;
    try {
        const claim = await fetchFromGS('atualizarTratando', { uuid: a.id, tratandoPor: sessao.nome }, {
            cache:false, dedupe:false, retries:0, timeoutMs:7000
        });
        if (!claim || claim.ok !== true) {
            if (claim && claim.ocupado) {
                alert('⚠️ Esta venda está sendo tratada por ' + (claim.tratandoPor || 'outro usuário') + '.');
                if (String(vendaSendoVisualizada) === String(a.id)) {
                    document.getElementById('modalAtivacao').style.display = 'none';
                    vendaSendoVisualizada = null;
                }
            }
            return;
        }
        a.tratandoPor = sessao.nome;
        salvarDB();
        stageIniciarTratandoHeartbeat(a.id);
    } catch (e) {
        // Falha de reserva não bloqueia abertura. A gravação final continuará
        // protegida pelo lock do servidor e pela reconciliação oficial.
        console.warn('Reserva em segundo plano:', e);
    }
}

async function abrirModalAtivacao(id) {
    const a = findAtivacaoById(id);
    if (!a) { alert('Venda não encontrada'); return; }
    if (a.newBadge) { a.newBadge = false; salvarDB(); }

    vendaSendoVisualizada = a.id;

    // O modal abre imediatamente. A reserva multi-admin acontece em segundo plano.
    a.tratandoPor = sessao.nome;
    salvarDB();

    const statusOptions = DB.statusFlags.map(f =>
        '<option value="' + f.nome + '" ' + (a.status === f.nome ? 'selected' : '') + '>' + f.nome + '</option>'
    ).join('');

    const html = '' +
    '<div class="form-grid" style="grid-template-columns: 1fr 1fr 1fr; gap: 10px;">' +
        '<div class="input-group"><label>Status</label><select id="editStatus">' + statusOptions + '</select></div>' +
        '<div class="input-group"><label>Plano</label><input value="' + (a.produto || a.plano || '') + '" id="editProduto"></div>' +
        '<div class="input-group"><label>Valor</label><input value="' + (a.valor || '') + '" id="editValor"></div>' +
        '<div class="input-group"><label>Nome Completo</label><input value="' + (a.nomeCompleto || '') + '" id="editNomeCompleto"></div>' +
        '<div class="input-group"><label>CPF</label><input value="' + (a.cpf || '') + '" id="editCpf"></div>' +
        '<div class="input-group"><label>Nome da Mãe</label><input value="' + (a.nomeMae || '') + '" id="editNomeMae"></div>' +
        '<div class="input-group"><label>Data Nasc.</label><input value="' + (a.dataNasc || '') + '" id="editDataNasc"></div>' +
        '<div class="input-group"><label>RG</label><input value="' + (a.rg || '') + '" id="editRg"></div>' +
        '<div class="input-group"><label>Órgão Exp.</label><input value="' + (a.orgaoExpeditor || '') + '" id="editOrgaoExpeditor"></div>' +
        '<div class="input-group"><label>Data Exp.</label><input value="' + (a.dataExpedicao || '') + '" id="editDataExpedicao"></div>' +
        '<div class="input-group"><label>Email</label><input value="' + (a.email || '') + '" id="editEmail"></div>' +
        '<div class="input-group"><label>Tel 1</label><input value="' + (a.telefone1 || '') + '" id="editTelefone1"></div>' +
        '<div class="input-group"><label>Tel 2</label><input value="' + (a.telefone2 || '') + '" id="editTelefone2"></div>' +
        '<div class="input-group"><label>CEP</label><input value="' + (a.cep || '') + '" id="editCep"></div>' +
        '<div class="input-group"><label>Logradouro</label><input value="' + (a.logradouro || '') + '" id="editLogradouro"></div>' +
        '<div class="input-group"><label>N°</label><input value="' + (a.numero || '') + '" id="editNumero"></div>' +
        '<div class="input-group"><label>Complemento</label><input value="' + (a.complemento || '') + '" id="editComplemento"></div>' +
        '<div class="input-group"><label>Bairro</label><input value="' + (a.bairro || '') + '" id="editBairro"></div>' +
        '<div class="input-group"><label>Estado</label><input value="' + (a.uf || '') + '" id="editUf"></div>' +
        '<div class="input-group"><label>Cidade</label><input value="' + (a.cidade || '') + '" id="editCidade"></div>' +
        '<div class="input-group"><label>Ponto Ref.</label><input value="' + (a.pontoReferencia || '') + '" id="editPontoReferencia"></div>' +
        '<div class="input-group"><label>Velocidade</label><input value="' + (a.velocidade || '') + '" id="editVelocidade"></div>' +
        '<div class="input-group"><label>Vencimento</label><input value="' + (a.vencimento || '') + '" id="editVencimento"></div>' +
        '<div class="input-group"><label>Pagamento</label><input value="' + (a.formaPagamento || '') + '" id="editFormaPagamento"></div>' +
        '<div class="input-group"><label>HP</label><input value="' + (a.hp || '') + '" id="editHp"></div>' +
        '<div class="input-group"><label>Viabilidade</label><input value="' + (a.viabilidade || '') + '" id="editViabilidade"></div>' +
        '<div class="input-group"><label>Plano Tipo</label><input value="' + (a.planoTipo || '') + '" id="editPlanoTipo"></div>' +
        '<div class="input-group"><label>Tipo Aprov.</label><input value="' + (a.tipoAprovacao || '') + '" id="editTipoAprovacao"></div>' +
        '<div class="input-group"><label>Origem da Venda</label>' +
        '<select id="editOrigemVenda">' +
          '<option value="">Selecione</option>' +
          '<option value="MAILING PLANILHA" ' + (a.origemVenda === 'MAILING PLANILHA' ? 'selected' : '') + '>MAILING PLANILHA</option>' +
          '<option value="MARKETING PLACE" ' + (a.origemVenda === 'MARKETING PLACE' ? 'selected' : '') + '>MARKETING PLACE</option>' +
          '<option value="MAILING CONEXAO" ' + (a.origemVenda === 'MAILING CONEXAO' ? 'selected' : '') + '>MAILING CONEXAO</option>' +
          '<option value="META" ' + (a.origemVenda === 'META' ? 'selected' : '') + '>META</option>' +
        '</select></div>' +
        '<div class="input-group"><label>Observação</label><textarea id="editObservacao" style="height:38px;">' + (a.observacao || '') + '</textarea></div>' +
    '</div>';

    const conteudo = document.getElementById('conteudoModalAtivacao');
    conteudo.innerHTML = '';
    conteudo.insertAdjacentHTML('beforeend', html);

    document.getElementById('infoContrato').value = a.contrato || '';
    document.getElementById('infoData').value = a.infoData || '';
    document.getElementById('infoPeriodo').value = a.infoPeriodo || '';
    document.getElementById('modalAtivacao').style.display = 'flex';
    stageReservarVendaSegundoPlano(a);
}

function cancelarEdicaoAtivacao() {
    const a = findAtivacaoById(vendaSendoVisualizada);
    if (a) {
        fetchFromGS('atualizarTratando', { uuid: a.id, tratandoPor: '' }, {cache:false,dedupe:false,retries:0,timeoutMs:7000}).catch(()=>{});
        a.tratandoPor = null;
        salvarDB();
    }
    stagePararTratandoHeartbeat();
    document.getElementById('modalAtivacao').style.display = 'none';
    vendaSendoVisualizada = null;
    carregarAtivacoes();
}

async function fecharModalAtivacao() {
    const modalImediato = document.getElementById('modalAtivacao');
    if (modalImediato) modalImediato.style.display = 'none';
    stagePararTratandoHeartbeat();
    const a = findAtivacaoById(vendaSendoVisualizada);
    if (a) {
        const snapshot = { ...a };
        const novoStatus = document.getElementById('editStatus') ? document.getElementById('editStatus').value : a.status;

        a.nomeCompleto = document.getElementById('editNomeCompleto') ? document.getElementById('editNomeCompleto').value : a.nomeCompleto || '';
        a.cpf = document.getElementById('editCpf') ? document.getElementById('editCpf').value : a.cpf || '';
        a.dataNasc = document.getElementById('editDataNasc') ? document.getElementById('editDataNasc').value : a.dataNasc || '';
        a.nomeMae = document.getElementById('editNomeMae') ? document.getElementById('editNomeMae').value : a.nomeMae || '';
        a.rg = document.getElementById('editRg') ? document.getElementById('editRg').value : a.rg || '';
        a.orgaoExpedidor = document.getElementById('editOrgaoExpedidor') ? document.getElementById('editOrgaoExpedidor').value : a.orgaoExpedidor || '';
        a.dataExpedicao = document.getElementById('editDataExpedicao') ? document.getElementById('editDataExpedicao').value : a.dataExpedicao || '';
        a.email = document.getElementById('editEmail') ? document.getElementById('editEmail').value : a.email || '';
        a.telefone1 = document.getElementById('editTelefone1') ? document.getElementById('editTelefone1').value : a.telefone1 || '';
        a.telefone2 = document.getElementById('editTelefone2') ? document.getElementById('editTelefone2').value : a.telefone2 || '';
        a.cep = document.getElementById('editCep') ? document.getElementById('editCep').value : a.cep || '';
        a.logradouro = document.getElementById('editLogradouro') ? document.getElementById('editLogradouro').value : a.logradouro || '';
        a.numero = document.getElementById('editNumero') ? document.getElementById('editNumero').value : a.numero || '';
        a.complemento = document.getElementById('editComplemento') ? document.getElementById('editComplemento').value : a.complemento || '';
        a.bairro = document.getElementById('editBairro') ? document.getElementById('editBairro').value : a.bairro || '';
        a.uf = document.getElementById('editUf') ? document.getElementById('editUf').value : a.uf || '';
        a.cidade = document.getElementById('editCidade') ? document.getElementById('editCidade').value : a.cidade || '';
        a.pontoReferencia = document.getElementById('editPontoReferencia') ? document.getElementById('editPontoReferencia').value : a.pontoReferencia || '';
        a.velocidade = document.getElementById('editVelocidade') ? document.getElementById('editVelocidade').value : a.velocidade || '';
        a.produto = document.getElementById('editProduto') ? document.getElementById('editProduto').value : (a.produto || a.plano || '');
        a.plano = a.produto;
        a.valor = document.getElementById('editValor') ? document.getElementById('editValor').value.replace(/R\$/gi, '').trim() : a.valor || '';
        a.vencimento = document.getElementById('editVencimento') ? document.getElementById('editVencimento').value : a.vencimento || '';
        a.formaPagamento = document.getElementById('editFormaPagamento') ? document.getElementById('editFormaPagamento').value : a.formaPagamento || '';
        a.hp = document.getElementById('editHp') ? document.getElementById('editHp').value : a.hp || '';
        a.viabilidade = document.getElementById('editViabilidade') ? document.getElementById('editViabilidade').value : a.viabilidade || '';
        a.planoTipo = document.getElementById('editPlanoTipo') ? document.getElementById('editPlanoTipo').value : a.planoTipo || '';
        a.tipoAprovacao = document.getElementById('editTipoAprovacao') ? document.getElementById('editTipoAprovacao').value : a.tipoAprovacao || '';
        a.observacao = document.getElementById('editObservacao') ? document.getElementById('editObservacao').value : a.observacao || '';
        a.contrato = document.getElementById('infoContrato') ? document.getElementById('infoContrato').value : a.contrato || '';
        a.infoData = document.getElementById('infoData') ? document.getElementById('infoData').value : a.infoData || '';
        a.infoPeriodo = document.getElementById('infoPeriodo') ? document.getElementById('infoPeriodo').value : a.infoPeriodo || '';
        a.origemVenda = document.getElementById('editOrigemVenda') ? document.getElementById('editOrigemVenda').value : a.origemVenda || '';

        const elAtivadoPor = document.getElementById('infoAtivadoPor');
        if (elAtivadoPor) a.ativadoPor = elAtivadoPor.value || '';
        a.ativadoPor = a.ativadoPor || '';

        if (novoStatus === 'Aprovado' && snapshot.status !== 'Aprovado') {
            if (!a.contrato || !a.infoData || !a.infoPeriodo) {
                Object.assign(a, snapshot);
                alert('⚠️ Preencha Contrato, Data e Período de Instalação antes de aprovar.');
                return;
            }

            if (!confirm('Aprovar esta venda?')) {
                Object.assign(a, snapshot);
                return;
            }

            const parametrosAprovacao = {
                uuid: a.id, status: 'APROVADO', contrato: a.contrato,
                infoData: a.infoData, infoPeriodo: a.infoPeriodo,
                ativadoPor: a.ativadoPor, observacao: a.observacao, origemVenda: a.origemVenda
            };
            try {
                // O backend já possui os dados completos em PENDENTES. Enviamos
                // somente os campos realmente necessários para reduzir drasticamente
                // a URL e a chance de falha de comunicação.
                const resp = await fetchFromGS('aprovarVenda', parametrosAprovacao,
                    { cache: false, dedupe: false, retries: 0, timeoutMs: 25000 });

                if (!stageAprovacaoConfirmada(resp)) {
                    throw new Error((resp && resp.erro) || 'O servidor não confirmou a aprovação.');
                }

                a.status = 'Aprovado';
                a.finalizada = true;
                a.instalacaoStatus = 'Aguardando';
                a.tratandoPor = null;
                salvarDB();
                stageInvalidarCacheRede();

                // A própria resposta da aprovação já traz a venda aprovada.
                // Portanto ela aparece imediatamente sem depender de um snapshot grande.
                if (resp.venda) {
                    stageMesclarVendaAprovadaResposta(resp.venda);
                }

                // Uma única reconciliação orientada por versão, em segundo plano.
                stageMarcarSyncNecessaria('operacional');
                stageSincronizarSeMudou(false).catch(() => {});

                if (document.getElementById('secao-ativacoes') && document.getElementById('secao-ativacoes').classList.contains('section-active')) carregarAtivacoes(1);
                if (document.getElementById('secao-vendasAprovadas') && document.getElementById('secao-vendasAprovadas').classList.contains('section-active')) carregarVendasAprovadas(1);

                alert(resp.reparadaUnificada
                    ? '✅ Venda aprovada e UNIFICADA reparada!'
                    : '✅ Venda aprovada!');

            } catch (erroAprovacao) {
                console.error('Erro/timeout ao aprovar venda:', erroAprovacao);

                // Timeout não significa que a gravação falhou. Confirma o UUID
                // diretamente no servidor ANTES de desfazer o estado local.
                let estadoServidor = await stageEsperarVendaNoServidor(a.id, 2, 700, 4500);
                // Repetir pelo mesmo UUID também completa uma gravação parcial.
                if (estadoServidor && estadoServidor.ok && estadoServidor.emVendas &&
                    estadoServidor.aprovacaoCompleta === false) {
                    try {
                        const reparo = await fetchFromGS('aprovarVenda', parametrosAprovacao,
                            { cache: false, dedupe: false, retries: 0, timeoutMs: 25000 });
                        if (stageAprovacaoConfirmada(reparo)) {
                            estadoServidor = reparo;
                            if (reparo.venda) stageMesclarVendaAprovadaResposta(reparo.venda);
                        }
                    } catch (erroReparo) { console.warn('UNIFICADA ainda precisa de reparo:', erroReparo); }
                }
                if (stageAprovacaoConfirmada(estadoServidor)) {
                    a.status = 'Aprovado';
                    a.finalizada = true;
                    a.instalacaoStatus = 'Aguardando';
                    a.tratandoPor = null;
                    salvarDB();
                    stageInvalidarCacheRede();
                    stageMarcarSyncNecessaria('operacional');
                    stageSincronizarSeMudou(false).catch(() => {});
                    alert('✅ Aprovação confirmada em VENDAS e UNIFICADA.');
                } else {
                    Object.assign(a, snapshot);
                    salvarDB();
                    if (estadoServidor && estadoServidor.ok && estadoServidor.emVendas) {
                        alert('⚠️ A venda está em VENDAS, mas a UNIFICADA ainda não foi confirmada. Execute diagnosticarUnificada no Apps Script e confira o erro: ' + erroAprovacao.message);
                    } else if (estadoServidor && estadoServidor.ok && estadoServidor.estado === 'PENDENTE') {
                        alert('⚠️ A venda continua pendente. ' + erroAprovacao.message + '\nTente aprovar novamente após corrigir o erro.');
                    } else {
                        alert('⚠️ Não foi possível confirmar a aprovação agora. A venda foi mantida no CRM e será reconciliada automaticamente na próxima conexão.');
                    }
                }
                return;
            }

        } else if (snapshot.status === 'Aprovado') {
            // Venda já aprovada: o modal de ativação não deve reprocessar aprovação.
            a.status = 'Aprovado';
            salvarDB();

        } else {
            a.status = novoStatus;
            salvarDB();

            try {
                const resp = await fetchFromGS('atualizarPendente', {
                    uuid: a.id,
                    status: novoStatus,
                    observacao: a.observacao,
                    contrato: a.contrato,
                    infoData: a.infoData,
                    infoPeriodo: a.infoPeriodo,
                    ativadoPor: a.ativadoPor,
                    origemVenda: a.origemVenda
                }, { cache: false, dedupe: false, retries: 0, timeoutMs: 10000 });

                if (resp && resp.ok === false) {
                    throw new Error(resp.erro || 'Falha ao atualizar venda pendente.');
                }
            } catch (erroPendente) {
                Object.assign(a, snapshot);
                salvarDB();
                alert('❌ Não foi possível atualizar a venda.\n' + (erroPendente && erroPendente.message ? erroPendente.message : String(erroPendente)));
                return;
            }
        }

        a.tratandoPor = null;
        salvarDB();
        try {
            fetchFromGS('atualizarTratando', { uuid: a.id, tratandoPor: '' }, { cache: false, dedupe: false, retries: 0, timeoutMs: 7000 }).catch(()=>{});
        } catch (e) {
            console.warn('Não foi possível liberar TratandoPor:', e);
        }
    }

    stagePararTratandoHeartbeat();
    const modal = document.getElementById('modalAtivacao');
    if (modal) modal.style.display = 'none';
    vendaSendoVisualizada = null;
    carregarAtivacoes();
    if (document.getElementById('secao-vendasAprovadas') && document.getElementById('secao-vendasAprovadas').classList.contains('section-active')) carregarVendasAprovadas();
    if (sessao && sessao.tipo === 'admin') renderizarDashboardLocal();
}

function abrirModalInfoAdicional() {
    if (!vendaSendoVisualizada) { alert('Nenhuma venda selecionada.'); return; }
    carregarDropdownAtivadoPor();
    document.getElementById('modalInfoAdicional').style.display = 'flex';
}

function fecharModalInfoAdicional() { document.getElementById('modalInfoAdicional').style.display = 'none'; }

async function salvarInfoAdicional() {
    if (!vendaSendoVisualizada) {
        alert('Nenhuma venda selecionada.');
        fecharModalInfoAdicional();
        return;
    }
    const a = findAtivacaoById(vendaSendoVisualizada);
    if (!a) {
        alert('Venda não encontrada.');
        fecharModalInfoAdicional();
        return;
    }

    const novosDados = {
        contrato: document.getElementById('infoContrato').value,
        infoData: document.getElementById('infoData').value,
        infoPeriodo: document.getElementById('infoPeriodo').value,
        ativadoPor: (document.getElementById('infoAtivadoPor') || {}).value || ''
    };

    try {
        const resp = await fetchFromGS('atualizarInfoAdicional', {
            uuid: a.id,
            ...novosDados
        }, { cache: false, dedupe: false, retries: 0, timeoutMs: 10000 });

        if (!resp || resp.ok !== true) {
            throw new Error((resp && resp.erro) || 'O servidor não confirmou a gravação.');
        }

        Object.assign(a, novosDados);
        salvarDB();
        stageInvalidarCacheRede();
        alert('✅ Informações adicionais salvas!');
        fecharModalInfoAdicional();
    } catch (e) {
        console.error('Erro ao salvar informações adicionais:', e);
        alert('❌ Não foi possível salvar no servidor. Nenhuma alteração local foi confirmada.\n' + (e.message || e));
    }
}


// ===== VENDAS APROVADAS =====
function carregarVendasAprovadas(pagina) {
    if (!pagina) pagina = paginaAtualVendasAprovadas;
    const tabela = document.getElementById('tabelaVendasAprovadas');
    if (!tabela) return;
    let aprovadas = DB.ativacoes
        .filter(a => a.status === 'Aprovado')
        .sort((a, b) => stageOrdemVenda(b) - stageOrdemVenda(a));

    const elFiltroData = document.getElementById('filtroDataAprovadas');
    const filtroData = elFiltroData ? elFiltroData.value : null;
    if (filtroData) {
        const filtroDate = new Date(filtroData + 'T00:00:00');
        aprovadas = aprovadas.filter(a => { const aDate = parseDateBR(a.data); return aDate && aDate.getTime() === filtroDate.getTime(); });
    }
    const total = aprovadas.length;
    const totalPaginas = Math.ceil(total / itensPorPagina);
    paginaAtualVendasAprovadas = Math.min(pagina, totalPaginas || 1);
    const inicio = (paginaAtualVendasAprovadas - 1) * itensPorPagina;
    const itensExibidos = aprovadas.slice(inicio, inicio + itensPorPagina);
    tabela.innerHTML = '';
    tabela.insertAdjacentHTML('beforeend', itensExibidos.length ? itensExibidos.map(a => {
        const vendedor = DB.usuarios.find(u => stageVendaPertenceUsuario(a, u));
        const nomeVendedor = vendedor ? vendedor.nome : (a.vendedorNome || 'N/A');
        const dataFormatada = a.data ? formatarBR(a.data) : '—';
        return '<tr>' +
            '<td><strong>' + (a.nomeCompleto || '—') + '</strong></td>' +
            '<td>' + (a.produto || a.plano || '—') + '</td>' +
            '<td>' + nomeVendedor + '</td>' +
            '<td>R$ ' + (parseFloat(String(a.valor || '0').replace(/[R\$\s]/g, '').replace(',', '.')) || 0).toFixed(2).replace('.', ',') + '</td>' +
            '<td>' + dataFormatada + '</td>' +
            '<td>' + (a.origemVenda || '—') + '</td>' +
            '<td>' +
                '<button onclick="abrirModalVisualizacao(\'' + a.id + '\')" class="btn-glass-sm"><i class="fas fa-eye"></i></button>' +
                (sessao.tipo === 'admin' ? '<button onclick="removerVenda(\'' + a.id + '\')" class="btn-glass-sm" style="background:rgba(255,71,87,0.2);border-color:#ff4757;color:#ff4757;"><i class="fas fa-trash"></i></button>' : '') +
            '</td>' +
        '</tr>';
    }).join('') : '<tr><td colspan="7" style="text-align:center;padding:30px;">Nenhuma venda aprovada</td></tr>');
    atualizarControlesPaginacao('paginacaoVendasAprovadas', paginaAtualVendasAprovadas, totalPaginas, total);
}

function mudarPaginaVendasAprovadas(direcao) {
    if (direcao === 'anterior' && paginaAtualVendasAprovadas > 1) carregarVendasAprovadas(paginaAtualVendasAprovadas - 1);
    else if (direcao === 'proximo') {
        let aprovadas = DB.ativacoes.filter(a => a.status === 'Aprovado');
        const totalPaginas = Math.ceil(aprovadas.length / itensPorPagina);
        if (paginaAtualVendasAprovadas < totalPaginas) carregarVendasAprovadas(paginaAtualVendasAprovadas + 1);
    }
}

async function abrirModalVisualizacao(id) {
    const idStr = String(id);
    const a = DB.ativacoes.find(x => String(x.id) === idStr);
    if (!a) { alert('Venda não encontrada'); return; }
    if (sessao.tipo !== 'admin' && !stageVendaPertenceSessao(a)) {
        alert('Você não tem permissão.');
        return;
    }

    vendaSendoVisualizada = idStr;
    const flag = DB.statusFlags.find(f => f.nome === a.status) || { cor: '#fff' };
    const readonlyAttr = (sessao.tipo !== 'admin') ? 'readonly' : '';
    let html = '';

    if (a.contrato || a.infoData || a.infoPeriodo) {
        html += '<div class="instalacao-info-top">' +
            '<div class="info-item"><span class="label">📄 Contrato</span><span class="value">' + stageEscapeHtml(a.contrato || '—') + '</span></div>' +
            '<div class="info-item"><span class="label">📅 Data Instalação</span><span class="value">' + stageEscapeHtml(a.infoData ? formatarBR(a.infoData) : '—') + '</span></div>' +
            '<div class="info-item"><span class="label">⏰ Período</span><span class="value">' + stageEscapeHtml(a.infoPeriodo || '—') + '</span></div>' +
        '</div>';
    }

    html += '<div style="display:flex;flex-wrap:wrap;gap:10px;margin-bottom:15px;">' +
        '<span style="background:rgba(255,255,255,0.05);padding:5px 10px;border-radius:8px;"><strong>Status:</strong> <span style="color:' + stageEscapeHtml(flag.cor) + '">' + stageEscapeHtml(a.status) + '</span></span>' +
        '<span style="background:rgba(255,255,255,0.05);padding:5px 10px;border-radius:8px;"><strong>Plano:</strong> ' + stageEscapeHtml(a.plano || a.produto || '') + '</span>' +
        '<span style="background:rgba(255,255,255,0.05);padding:5px 10px;border-radius:8px;"><strong>Valor:</strong> R$ ' + (parseFloat(String(a.valor || 0).replace(/[R\$\s]/g, '').replace(',', '.')) || 0).toFixed(2).replace('.', ',') + '</span>' +
    '</div>' +
    '<div class="form-grid" style="grid-template-columns:1fr 1fr;gap:8px;">';

    // ============================================================
    // NOVO: CAMPO VENDEDOR — EDITÁVEL SOMENTE PELO ADM
    // ============================================================
    const vendedoresAtivos = (DB.usuarios || [])
        .filter(u => u && !u.deletedAt && u.ativo === true && String(u.categoria || u.tipo || '').toLowerCase() === 'vendedor')
        .sort((x, y) => String(x.nome || '').localeCompare(String(y.nome || ''), 'pt-BR'));

    const vendedorAtual = vendedoresAtivos.find(u =>
        Number(u.id) === Number(a.vendedor_id)
    ) || vendedoresAtivos.find(u =>
        stageNormalizarTexto(u.nome) === stageNormalizarTexto(a.vendedorNome)
    );

    if (sessao.tipo === 'admin') {
        let optionsVendedor = '';
        const loginAtual = vendedorAtual ? String(vendedorAtual.usuario || '').trim() : '';

        if (!vendedorAtual && a.vendedorNome) {
            optionsVendedor += '<option value="" selected>' + stageEscapeHtml(a.vendedorNome) + ' — atual</option>';
        } else if (!a.vendedorNome) {
            optionsVendedor += '<option value="" selected>Selecione um vendedor</option>';
        }

        vendedoresAtivos.forEach(u => {
            const login = String(u.usuario || '').trim();
            const selecionado = vendedorAtual && String(vendedorAtual.usuario || '').trim().toUpperCase() === login.toUpperCase();
            optionsVendedor += '<option value="' + stageEscapeHtml(login) + '" ' + (selecionado ? 'selected' : '') + '>' + stageEscapeHtml(u.nome || login) + '</option>';
        });

        if (!optionsVendedor) optionsVendedor = '<option value="">Nenhum vendedor ativo encontrado</option>';

        html += '<div class="input-group"><label>Vendedor <span style="font-size:10px;opacity:.6;">(ADM)</span></label>' +
            '<select id="viewVendedorUsuario" data-vendedor-atual="' + stageEscapeHtml(loginAtual) + '">' + optionsVendedor + '</select>' +
            '<small style="opacity:.6;display:block;margin-top:4px;">Sincroniza VENDAS e UNIFICADA pelo UUID.</small></div>';
    } else {
        html += '<div class="input-group"><label>Vendedor</label><input id="viewVendedorNome" value="' + stageEscapeHtml(a.vendedorNome || '') + '" readonly></div>';
    }

    const campos = [
        ['Nome Completo', a.nomeCompleto, 'viewNomeCompleto'], ['CPF', a.cpf, 'viewCpf'], ['Data Nasc.', a.dataNasc ? formatarBR(a.dataNasc) : '', 'viewDataNasc'],
        ['Órgão Exp.', a.orgaoExpeditor, 'viewOrgaoExpeditor'], ['Nome da Mãe', a.nomeMae, 'viewNomeMae'], ['RG', a.rg, 'viewRg'],
        ['Data Exp.', a.dataExpedicao ? formatarBR(a.dataExpedicao) : '', 'viewDataExpedicao'], ['Email', a.email, 'viewEmail'],
        ['Tel 1', a.telefone1, 'viewTelefone1'], ['Tel 2', a.telefone2, 'viewTelefone2'], ['CEP', a.cep, 'viewCep'],
        ['Logradouro', a.logradouro, 'viewLogradouro'], ['N°', a.numero, 'viewNumero'], ['Complemento', a.complemento, 'viewComplemento'],
        ['Bairro', a.bairro, 'viewBairro'], ['Estado', a.uf, 'viewUf'], ['Cidade', a.cidade, 'viewCidade'],
        ['Ponto Ref.', a.pontoReferencia, 'viewPontoReferencia'], ['Data da Venda', a.data || '', 'viewDataVenda'], ['Ativado Por', a.ativadoPor || '', 'viewAtivadoPor'],
        ['Velocidade', a.velocidade, 'viewVelocidade'], ['Produto', a.produto || a.plano, 'viewProduto'],
        ['Valor', a.valor, 'viewValor'], ['Vencimento', a.vencimento, 'viewVencimento'], ['Pagamento', a.formaPagamento, 'viewFormaPagamento'],
        ['HP', a.hp, 'viewHp'], ['Viabilidade', a.viabilidade, 'viewViabilidade'], ['Plano Tipo', a.planoTipo, 'viewPlanoTipo'],
        ['Tipo Aprov.', a.tipoAprovacao, 'viewTipoAprovacao'],
        ['Origem da Venda', a.origemVenda || '', 'viewOrigemVenda'],
        ['Observação', a.observacao || '', 'viewObservacao']
    ];

    campos.forEach(([label, valor, idCampo]) => {
        if (label === 'Observação') {
            html += '<div class="input-group" style="grid-column:span 2;"><label>' + stageEscapeHtml(label) + '</label><textarea id="' + idCampo + '" style="background:rgba(255,255,255,0.03);border:1px solid rgba(255,255,255,0.05);min-height:80px;" ' + readonlyAttr + '>' + stageEscapeHtml(valor || '') + '</textarea></div>';
        } else {
            // A data da venda aprovada é histórica e não pode ser alterada por edição comum.
            const somenteLeituraCampo = (idCampo === 'viewDataVenda') ? 'readonly' : readonlyAttr;
            html += '<div class="input-group"><label>' + stageEscapeHtml(label) + '</label><input id="' + idCampo + '" value="' + stageEscapeHtml(valor || '') + '" style="background:rgba(255,255,255,0.03);border:1px solid rgba(255,255,255,0.05);" ' + somenteLeituraCampo + '></div>';
        }
    });

    html += '</div>' +
    '<div style="display:flex;justify-content:flex-end;gap:10px;margin-top:16px;">' +
        '<button onclick="fecharModalVisualizacao()" class="btn-glass-sm" style="background:rgba(255,255,255,0.08);border:1px solid rgba(255,255,255,0.12);">Fechar</button>';
    if (sessao.tipo === 'admin') {
        html += '<button id="btnSalvarVendaAprovada" onclick="salvarEdicaoVenda()" class="btn-glass-sm" style="background:#2ed573;color:#0b0b0b;">Salvar alterações</button>';
    }
    html += '</div>';

    const conteudo = document.getElementById('conteudoModalVisualizacao');
    conteudo.innerHTML = '';
    conteudo.insertAdjacentHTML('beforeend', html);
    document.getElementById('modalVisualizacao').style.display = 'flex';
}

function fecharModalVisualizacao() {
    const modal = document.getElementById('modalVisualizacao');
    if (modal) modal.style.display = 'none';
    vendaSendoVisualizada = null;
}

async function salvarEdicaoVenda() {
    if (!sessao || sessao.tipo !== 'admin') return;

    const idStr = String(vendaSendoVisualizada || '');
    const a = DB.ativacoes.find(x => String(x.id) === idStr);
    if (!a) { alert('Venda não encontrada.'); return; }

    const snapshot = { ...a };
    const getVal = function(idCampo, fallback) {
        const el = document.getElementById(idCampo);
        return el ? String(el.value || '').trim() : String(fallback || '');
    };

    // Atualiza a cópia local; se o backend falhar, fazemos rollback do objeto.
    a.nomeCompleto = getVal('viewNomeCompleto', a.nomeCompleto);
    a.cpf = getVal('viewCpf', a.cpf);
    a.dataNasc = getVal('viewDataNasc', a.dataNasc);
    a.orgaoExpedidor = getVal('viewOrgaoExpeditor', a.orgaoExpedidor);
    a.nomeMae = getVal('viewNomeMae', a.nomeMae);
    a.rg = getVal('viewRg', a.rg);
    a.dataExpedicao = getVal('viewDataExpedicao', a.dataExpedicao);
    a.email = getVal('viewEmail', a.email);
    a.telefone1 = getVal('viewTelefone1', a.telefone1);
    a.telefone2 = getVal('viewTelefone2', a.telefone2);
    a.cep = getVal('viewCep', a.cep);
    a.logradouro = getVal('viewLogradouro', a.logradouro);
    a.numero = getVal('viewNumero', a.numero);
    a.complemento = getVal('viewComplemento', a.complemento);
    a.bairro = getVal('viewBairro', a.bairro);
    a.uf = getVal('viewUf', a.uf);
    a.cidade = getVal('viewCidade', a.cidade);
    a.pontoReferencia = getVal('viewPontoReferencia', a.pontoReferencia);
    a.velocidade = getVal('viewVelocidade', a.velocidade);
    a.produto = getVal('viewProduto', a.produto || a.plano);
    a.plano = a.produto;
    a.ativadoPor = getVal('viewAtivadoPor', a.ativadoPor);
    a.valor = getVal('viewValor', a.valor).replace(/R\$/gi, '').trim();
    a.vencimento = getVal('viewVencimento', a.vencimento);
    a.formaPagamento = getVal('viewFormaPagamento', a.formaPagamento);
    a.hp = getVal('viewHp', a.hp);
    a.viabilidade = getVal('viewViabilidade', a.viabilidade);
    a.planoTipo = getVal('viewPlanoTipo', a.planoTipo);
    a.tipoAprovacao = getVal('viewTipoAprovacao', a.tipoAprovacao);
    a.observacao = getVal('viewObservacao', a.observacao);
    a.origemVenda = getVal('viewOrigemVenda', a.origemVenda);

    const dadosEdicao = {
        uuid: a.id,
        cliente: a.nomeCompleto,
        cpf: a.cpf,
        dataNasc: a.dataNasc,
        nomeMae: a.nomeMae,
        rg: a.rg,
        orgaoExpedidor: a.orgaoExpedidor,
        dataExpedicao: a.dataExpedicao,
        email: a.email,
        telefone1: a.telefone1,
        telefone2: a.telefone2,
        cep: a.cep,
        logradouro: a.logradouro,
        numero: a.numero,
        complemento: a.complemento,
        bairro: a.bairro,
        uf: a.uf,
        cidade: a.cidade,
        pontoReferencia: a.pontoReferencia,
        plano: a.produto,
        velocidade: a.velocidade,
        valor: a.valor,
        vencimento: a.vencimento,
        formaPagamento: a.formaPagamento,
        hp: a.hp,
        viabilidade: a.viabilidade,
        planoTipo: a.planoTipo,
        tipoAprovacao: a.tipoAprovacao,
        ativadoPor: a.ativadoPor || '',
        observacao: a.observacao,
        contrato: a.contrato || '',
        infoData: a.infoData || '',
        infoPeriodo: a.infoPeriodo || '',
        origemVenda: a.origemVenda
    };

    const vendedorSelect = document.getElementById('viewVendedorUsuario');
    let alterouVendedor = false;
    if (vendedorSelect) {
        const vendedorNovo = String(vendedorSelect.value || '').trim();
        const vendedorAtual = String(vendedorSelect.dataset.vendedorAtual || '').trim();
        if (vendedorNovo && vendedorNovo.toUpperCase() !== vendedorAtual.toUpperCase()) {
            dadosEdicao.vendedorUsuario = vendedorNovo;
            alterouVendedor = true;
        }
    }

    const btn = document.getElementById('btnSalvarVendaAprovada');
    const btnHtml = btn ? btn.innerHTML : '';
    if (btn) {
        btn.disabled = true;
        btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Salvando...';
    }

    try {
        const resp = await fetchFromGS('editarVenda', dadosEdicao, {
            cache: false,
            dedupe: false,
            retries: 0,
            timeoutMs: 12000
        });

        if (!resp || !resp.ok) {
            throw new Error((resp && resp.erro) || 'O servidor não confirmou a alteração.');
        }

        if (resp.vendedorAlterado && resp.vendedorNome) {
            a.vendedorNome = resp.vendedorNome;
            if (resp.vendedorId !== undefined && resp.vendedorId !== null && resp.vendedorId !== '') {
                a.vendedor_id = Number(resp.vendedorId);
            }
        }

        salvarDB();
        stageInvalidarCacheRede();
        stageMarcarSyncNecessaria('operacional');
        stageSincronizarSeMudou(false).catch(()=>{});

        alert(alterouVendedor
            ? '✅ Venda atualizada e vendedor sincronizado em VENDAS + UNIFICADA!'
            : '✅ Dados atualizados!');

        carregarVendasAprovadas();
        if (sessao && sessao.tipo === 'admin') renderizarDashboardLocal();

        const modal = document.getElementById('modalVisualizacao');
        if (modal) modal.style.display = 'none';
        vendaSendoVisualizada = null;

    } catch (e) {
        Object.assign(a, snapshot);
        salvarDB();
        console.error('Erro ao editar venda aprovada:', e);
        alert('❌ Não foi possível salvar a venda.\n' + (e && e.message ? e.message : String(e)));
    } finally {
        if (btn) {
            btn.disabled = false;
            btn.innerHTML = btnHtml || 'Salvar alterações';
        }
    }
}

// ===== REMOVER VENDA =====
async function removerVenda(id) {
    if (!sessao || sessao.tipo !== 'admin') {
        alert('Apenas administradores podem remover vendas.');
        return;
    }

    const idStr = String(id || '');
    const venda = DB.ativacoes.find(a => String(a.id) === idStr);

    if (!venda) {
        alert('Venda não encontrada!');
        return;
    }

    if (!confirm('Remover permanentemente a venda de "' + (venda.nomeCompleto || '') + '"?')) return;

    if (!await stageEnfileirarExclusao(idStr)) {
        alert('❌ Não foi possível criar a fila segura de exclusão neste navegador. Tente novamente.');
        return;
    }

    // Some IMEDIATAMENTE da interface. O backend será confirmado pelo UUID.
    DB.ativacoes = DB.ativacoes.filter(a => String(a.id) !== idStr);
    salvarDB(true);
    stageInvalidarCacheRede();

    carregarVendasAprovadas(1);
    if (sessao && sessao.tipo === 'admin') renderizarDashboardLocal();

    stageEntrarMutacao();

    try {
        stagePostSemResposta('excluirVenda', { uuid: idStr }, 8000).catch(e => {
            console.warn('Exclusão enviada para nova tentativa automática:', e);
        });

        await stageDormir(300);

        if (await stageConfirmarExclusaoServidor(idStr)) {
            stageRemoverOutboxExclusao(idStr);
            alert('✅ Venda removida!');
        } else {
            stageAgendarExclusoes(2500);
            alert('✅ Exclusão registrada. O Google está demorando para responder, mas o CRM continuará confirmando automaticamente em segundo plano. Não precisa excluir novamente.');
        }
    } catch (err) {
        console.warn('Exclusão seguirá em segundo plano:', err);
        stageAgendarExclusoes(2500);
        alert('✅ Exclusão registrada com segurança e continuará em segundo plano.');
    } finally {
        stageSairMutacao();
    }
}

// ===== FUNÇÕES DO VENDEDOR =====
function limparFormularioVenda() {
    const ids = ['vNomeCompleto','vCpf','vDataNasc','vOrgaoExpeditor','vNomeMae','vRg','vDataExpedicao','vEmail','vTelefone1','vTelefone2','vCep','vLogradouro','vNumero','vComplemento','vBairro','vUf','vCidade','vPontoReferencia','vVelocidade','vPlano','vValor','vVencimento','vFormaPagamento','vHp','vViabilidade','vPlanoTipo','vTipoAprovacao','vOrigemVenda'];
    ids.forEach(id => { const el = document.getElementById(id); if (el) el.value = ''; });
    const checkAtual = document.getElementById('checkDataAtual');
    const checkNova = document.getElementById('checkNovaData');
    const inputNovaData = document.getElementById('inputNovaData');
    if (checkAtual) checkAtual.checked = true;
    if (checkNova) checkNova.checked = false;
    if (inputNovaData) { inputNovaData.style.display = 'none'; inputNovaData.value = ''; }
}

let enviandoVenda = false;
let cooldownTimer = null;

// 🔥 FUNÇÃO ENVIAR VENDA COM TRAVA DE 10 SEGUNDOS
function stageFingerprintEnvioVenda(campos, dataVenda) {
    const base = {
        vendedorId: sessao ? sessao.id : '',
        dataVenda: dataVenda || '',
        nomeCompleto: campos.nomeCompleto || '',
        cpf: campos.cpf || '',
        telefone1: campos.telefone1 || '',
        cep: campos.cep || '',
        numero: campos.numero || '',
        produto: campos.produto || '',
        valor: campos.valor || '',
        origemVenda: campos.origemVenda || ''
    };
    return JSON.stringify(base);
}

function stageObterUuidEnvio(fingerprint) {
    const storageKey = 'stage_envio_pendente_idempotencia';
    try {
        const raw = sessionStorage.getItem(storageKey);
        if (raw) {
            const salvo = JSON.parse(raw);
            if (salvo && salvo.fingerprint === fingerprint && salvo.uuid && (Date.now() - Number(salvo.criadoEm || 0)) < 5 * 60 * 1000) {
                return salvo.uuid;
            }
        }
    } catch (_) {}

    const uuid = stageGerarUUID();
    try {
        sessionStorage.setItem(storageKey, JSON.stringify({ fingerprint, uuid, criadoEm: Date.now() }));
    } catch (_) {}
    return uuid;
}

function stageLimparUuidEnvio() {
    try { sessionStorage.removeItem('stage_envio_pendente_idempotencia'); } catch (_) {}
}

async function enviarVenda() {
    if (enviandoVenda) {
        alert('⏳ Aguarde a confirmação do envio atual.');
        return;
    }

    if (!sessao) { alert('Sessão expirada.'); return; }

    const getVal = function(id) {
        const el = document.getElementById(id);
        return el ? String(el.value || '').trim() : '';
    };

    const campos = {
        viabilidade: getVal('vViabilidade'),
        planoTipo: getVal('vPlanoTipo'),
        tipoAprovacao: getVal('vTipoAprovacao'),
        nomeCompleto: getVal('vNomeCompleto'),
        cpf: getVal('vCpf'),
        dataNasc: getVal('vDataNasc'),
        orgaoExpedidor: getVal('vOrgaoExpeditor'),
        nomeMae: getVal('vNomeMae'),
        rg: getVal('vRg'),
        dataExpedicao: getVal('vDataExpedicao'),
        email: getVal('vEmail'),
        telefone1: getVal('vTelefone1'),
        telefone2: getVal('vTelefone2'),
        cep: getVal('vCep'),
        logradouro: getVal('vLogradouro'),
        numero: getVal('vNumero'),
        complemento: getVal('vComplemento'),
        bairro: getVal('vBairro'),
        uf: getVal('vUf'),
        cidade: getVal('vCidade'),
        pontoReferencia: getVal('vPontoReferencia'),
        velocidade: getVal('vVelocidade'),
        produto: getVal('vPlano'),
        plano: getVal('vPlano'),
        valor: getVal('vValor').replace(/R\$/gi, '').trim(),
        vencimento: getVal('vVencimento'),
        formaPagamento: getVal('vFormaPagamento'),
        hp: getVal('vHp')
    };

    const elOrigem = document.getElementById('vOrigemVenda');
    const origemVenda = elOrigem ? String(elOrigem.value || '').trim() : '';
    if (!origemVenda || origemVenda === 'Selecione') {
        alert('Preencha: origemVenda');
        return;
    }
    campos.origemVenda = origemVenda;

    const obrigatorios = ['nomeCompleto','cpf','dataNasc','email','telefone1','cep','logradouro','numero','bairro','uf','cidade','velocidade','produto','valor','vencimento','formaPagamento'];
    for (let c of obrigatorios) {
        if (!campos[c]) {
            alert('Preencha: ' + c);
            return;
        }
    }

    if (campos.dataNasc) {
        const d = parseDateBR(campos.dataNasc);
        campos.dataNasc = d ? dataParaBR(d) : campos.dataNasc;
    }
    if (campos.dataExpedicao) {
        const d = parseDateBR(campos.dataExpedicao);
        campos.dataExpedicao = d ? dataParaBR(d) : campos.dataExpedicao;
    }

    const dataVenda = obterDataVenda();
    const fingerprint = stageFingerprintEnvioVenda(campos, dataVenda);
    const uuidEnvio = stageObterUuidEnvio(fingerprint);

    const nova = {
        ...campos,
        uuid: uuidEnvio,
        vendedor_id: sessao.id,
        vendedorNome: sessao.nome,
        vendedorUsuario: sessao.usuario || '',
        status: 'Pendente',
        data: dataVenda,
        finalizada: false,
        createdAt: Date.now(),
        newBadge: true
    };

    enviandoVenda = true;
    const btn = document.querySelector('#secao-enviarVenda .btn-glass-primary');
    const btnOriginal = btn ? btn.innerHTML : '';
    if (btn) {
        btn.disabled = true;
        btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Enviando...';
    }

    if (cooldownTimer) clearTimeout(cooldownTimer);

    // Grava ANTES na fila local. Se o navegador fechar ou a rede cair no meio,
    // a venda será reenviada automaticamente com o mesmo UUID, sem duplicar.
    const filaSalva = await stageEnfileirarVenda(nova);
    if (!filaSalva) {
        enviandoVenda = false;
        if (btn) {
            btn.disabled = false;
            btn.innerHTML = btnOriginal || '<i class="fas fa-check"></i> Enviar Venda';
        }
        alert('❌ O navegador não conseguiu criar a fila de segurança local. Não feche a página e tente novamente.');
        return;
    }

    // A partir daqui a venda já está protegida em IndexedDB. O vendedor pode
    // continuar usando o CRM sem esperar uma execução longa do Apps Script.
    limparFormularioVenda();
    enviandoVenda = false;
    if (btn) {
        btn.disabled = false;
        btn.innerHTML = btnOriginal || '<i class="fas fa-check"></i> Enviar Venda';
    }

    const jaLocal = DB.ativacoes.some(x => String(x.id) === String(uuidEnvio));
    if (!jaLocal) DB.ativacoes.unshift({ ...nova, id: uuidEnvio, _syncPendente: true, newBadge: false });
    salvarDB(true);

    // Primeiro feedback = registrado com segurança, não fingimos confirmação do Google.
    alert('✅ Venda registrada. A sincronização com o servidor continuará em segundo plano. Você já pode continuar usando o CRM.');

    // Tenta confirmação imediatamente, sem prender formulário/botão.
    stageEnviarPendenteRobusto(nova).then(estado => {
        if (estado && estado.ok && estado.estado !== 'NAO_ENCONTRADA') {
            stageRemoverOutboxVenda(uuidEnvio);
            stageLimparUuidEnvio();
            stageInvalidarCacheRede();
            stageMarcarSyncNecessaria('operacional');
            stageSincronizarSeMudou(false).catch(() => {});
            console.log('✅ Venda confirmada no servidor:', uuidEnvio);
            stageToast('✅ Venda confirmada no servidor.');
        } else {
            stageAgendarOutbox(3000);
        }
    }).catch(() => stageAgendarOutbox(3000));

    return;
}


function carregarControleVendas() {
    const minhas = DB.ativacoes.filter(a => stageVendaPertenceSessao(a) && a.status === 'Aprovado').sort((a, b) => stageOrdemVenda(b) - stageOrdemVenda(a));
    const tabela = document.getElementById('tabelaControleVendas');
    if (!tabela) return;
    tabela.innerHTML = '';
    tabela.insertAdjacentHTML('beforeend', minhas.length ? minhas.map(a => {
        const flag = DB.statusFlags.find(f => f.nome === a.status) || { cor: '#fff' };
        return '<tr>' +
            '<td><strong>' + (a.nomeCompleto || '—') + '</strong></td>' +
            '<td>' + (a.plano || a.produto || '—') + '</td>' +
            '<td>R$ ' + (parseFloat(String(a.valor || '0').replace(/[R\$\s]/g, '').replace(',', '.')) || 0).toFixed(2).replace('.', ',') + '</td>' +
            '<td><span style="color:' + flag.cor + ';font-weight:600;">● ' + a.status + '</span></td>' +
            '<td>' + (a.data ? formatarBR(a.data) : '—') + '</td>' +
            '<td>' + (a.origemVenda || '—') + '</td>' +
            '<td><button onclick="abrirModalVisualizacao(\'' + a.id + '\')" class="btn-glass-sm"><i class="fas fa-eye"></i></button></td>' +
        '</tr>';
    }).join('') : '<tr><td colspan="7" style="text-align:center;padding:30px;">Nenhuma venda aprovada</td></tr>');
}

function carregarInstalacoes() {
   const aprovadas = DB.ativacoes.filter(a => stageVendaPertenceSessao(a) && a.status === 'Aprovado').sort((a, b) => stageOrdemVenda(b) - stageOrdemVenda(a));
    const tabela = document.getElementById('tabelaInstalacoes');
    if (!tabela) return;
    tabela.innerHTML = '';
    tabela.insertAdjacentHTML('beforeend', aprovadas.length ? aprovadas.map(a => {
        const st = a.instalacaoStatus || 'Aguardando';
        return '<tr>' +
            '<td><strong>' + (a.nomeCompleto || '—') + '</strong></td>' +
            '<td>' + (a.plano || a.produto || '—') + '</td>' +
            '<td><span style="color:#2ed573;font-weight:600;">● ' + a.status + '</span></td>' +
            '<td><select onchange="alterarStatusInstalacao(\'' + a.id + '\', this.value)" style="background:#2a1a1a;color:#fff;border:1px solid rgba(255,255,255,0.3);padding:6px 12px;border-radius:6px;font-size:13px;cursor:pointer;min-width:130px;">' +
                '<option value="Aguardando" ' + (st === 'Aguardando' ? 'selected' : '') + '>Aguardando</option>' +
                '<option value="Instalado" ' + (st === 'Instalado' ? 'selected' : '') + '>Instalado</option>' +
                '<option value="Cancelado" ' + (st === 'Cancelado' ? 'selected' : '') + '>Cancelado</option>' +
            '</select></td>' +
            '<td><button onclick="abrirModalVisualizacao(\'' + a.id + '\')" class="btn-glass-sm"><i class="fas fa-eye"></i></button></td>' +
        '</tr>';
    }).join('') : '<tr><td colspan="5" style="text-align:center;padding:30px;">Nenhuma venda para instalação</td></tr>');
}

async function alterarStatusInstalacao(id, novoStatus) {
    const a = DB.ativacoes.find(x => x.id === id);
    if (!a) return;
    if (novoStatus === 'Instalado' && sessao.tipo !== 'admin') {
        if (!confirm('⚠️ Confirmar instalação de "' + a.nomeCompleto + '"?')) {
            const sel = document.querySelector('select[onchange*="alterarStatusInstalacao(\'' + id + '\'"]');
            if (sel) sel.value = a.instalacaoStatus || 'Aguardando';
            return;
        }
    }
    const ant = a.instalacaoStatus; a.instalacaoStatus = novoStatus; salvarDB();
    try {
        const resp = await fetchFromGS('atualizarInstalacao', { uuid: a.id, status: novoStatus });
        if (resp && resp.ok) { stageMarcarSyncNecessaria('operacional'); stageSincronizarSeMudou(false).catch(()=>{}); if (sessao.tipo === 'vendedor') { carregarControleVendas(); carregarInstalacoes(); } }
        else { a.instalacaoStatus = ant; salvarDB(); alert('❌ Erro.'); carregarInstalacoes(); }
    } catch (err) { a.instalacaoStatus = ant; salvarDB(); alert('❌ Erro.'); carregarInstalacoes(); }
}

function mostrarSecaoVendedor(e, secao) {
    document.querySelectorAll('#vendedorScreen .section-active, #vendedorScreen .section-hidden').forEach(s => { s.style.display = 'none'; s.className = 'section-hidden'; });
    const el = document.getElementById('secao-' + secao); if(el){ el.style.display = 'block'; el.className = 'section-active'; }
    document.querySelectorAll('#vendedorScreen .nav-item').forEach(a => a.classList.remove('active'));
    if (e && e.currentTarget) e.currentTarget.classList.add('active');
    document.getElementById('tituloSecaoVendedor').innerHTML = { inicio: '🏠 Início', enviarVenda: '📨 Enviar Venda', controleVendas: '📋 Controle de Vendas', instalacoes: '🔧 Instalações' }[secao] || secao;

    if (secao === 'inicio') carregarInicioVendedor();
    if (secao === 'enviarVenda') { carregarOpcoesVenda(); carregarSelectProdutos(); }
    if (secao === 'controleVendas') carregarControleVendas();
    if (secao === 'instalacoes') carregarInstalacoes();

    stageSincronizarSeMudou(false).then(()=>{
        if (secao === 'inicio') carregarInicioVendedor();
        if (secao === 'enviarVenda') { carregarOpcoesVenda(); carregarSelectProdutos(); }
        if (secao === 'controleVendas') carregarControleVendas();
        if (secao === 'instalacoes') carregarInstalacoes();
    }).catch(()=>{});
}

function carregarInicioVendedor() {
    if (!sessao) return;
    document.getElementById('metaMensalVendedor').textContent = DB.metas.mensalVendas || 150;
    document.getElementById('metaDiariaVendedor').textContent = DB.metas.diariaVendas || 10;
    
    const vendas = DB.ativacoes.filter(a => stageVendaPertenceSessao(a) && a.status === 'Aprovado' && a.finalizada !== false);
    
    const hoje = new Date();
    const vendasMes = vendas.filter(v => {
        const p = v.data.split('/');
        return p.length === 3 && parseInt(p[2]) === hoje.getFullYear() && parseInt(p[1]) === (hoje.getMonth() + 1);
    });
    
    const total = vendasMes.length;
    const pct = Math.min((total / (DB.metas.mensalVendas || 150)) * 100, 100).toFixed(1);
    
    document.getElementById('realizadoVendedorMes').textContent = total;
    document.getElementById('faltamVendedorMes').textContent = Math.max((DB.metas.mensalVendas || 150) - total, 0);
    document.getElementById('totalVendasMesVendedor').textContent = total;
    document.getElementById('barraProgressoVendedor').style.width = pct + '%';
    
    atualizarPainelInstalacoes();
    carregarMetasAtivasVendedor();
}

function carregarMetasAtivasVendedor() {
    const container = document.getElementById('painelMetasVendedor');
    if (!container) return;
    let html = '';
    
    const vendasAprovadas = DB.ativacoes.filter(a => stageVendaPertenceSessao(a) && a.status === 'Aprovado');
    const hoje = new Date();
    
    const vendasMes = vendasAprovadas.filter(v => {
        const p = v.data.split('/');
        return p.length === 3 && parseInt(p[2]) === hoje.getFullYear() && parseInt(p[1]) === (hoje.getMonth() + 1);
    });
    
    const realizadoMes = vendasMes.length;
    const metaVendasMes = DB.metas.mensalVendas || 150;
    const pctVendas = Math.min((realizadoMes / metaVendasMes) * 100, 100).toFixed(1);
    html += '<div class="meta-vendedor-card"><span class="meta-vendedor-label">🎯 Minha Meta Mensal</span><span class="meta-vendedor-value">' + realizadoMes + '/' + metaVendasMes + '</span><div class="progresso-bar-container" style="height:8px;margin-top:6px;"><div class="progresso-bar-liquido" style="width:' + pctVendas + '%;"></div></div></div>';
    
    DB.metas.produtos.forEach(p => {
        const realizado = DB.ativacoes.filter(a => stageVendaPertenceSessao(a) && a.produto === p.produto && a.status === 'Aprovado');
        const realizadoMesProd = realizado.filter(v => {
            const pData = v.data.split('/');
            return pData.length === 3 && parseInt(pData[2]) === hoje.getFullYear() && parseInt(pData[1]) === (hoje.getMonth() + 1);
        }).length;
        const pctProd = Math.min((realizadoMesProd / p.mensal) * 100, 100).toFixed(1);
        html += '<div class="meta-vendedor-card"><span class="meta-vendedor-label">📦 ' + p.produto + '</span><span class="meta-vendedor-value">' + realizadoMesProd + '/' + p.mensal + '</span><div class="progresso-bar-container" style="height:8px;margin-top:6px;"><div class="progresso-bar-liquido" style="width:' + pctProd + '%;"></div></div></div>';
    });
    
    DB.metas.instalacoes.forEach(i => {
        if (i.tipo === 'empresa' || (i.tipo === 'vendedor' && i.entidadeId === sessao.id)) {
            const instaladas = DB.ativacoes.filter(a => stageVendaPertenceSessao(a) && a.instalacaoStatus === 'Instalado');
            const instaladasMes = instaladas.filter(v => {
                const pData = v.data.split('/');
                return pData.length === 3 && parseInt(pData[2]) === hoje.getFullYear() && parseInt(pData[1]) === (hoje.getMonth() + 1);
            }).length;
            const pctInst = Math.min((instaladasMes / i.mensal) * 100, 100).toFixed(1);
            html += '<div class="meta-vendedor-card"><span class="meta-vendedor-label">🔧 Instalações' + (i.tipo === 'vendedor' ? ' (Individual)' : ' (Empresa)') + '</span><span class="meta-vendedor-value">' + instaladasMes + '/' + i.mensal + '</span><div class="progresso-bar-container" style="height:8px;margin-top:6px;"><div class="progresso-bar-liquido" style="width:' + pctInst + '%;"></div></div></div>';
        }
    });
    
    container.innerHTML = html || '<div class="meta-vendedor-card"><span class="meta-vendedor-label">Nenhuma meta definida</span></div>';
}

function atualizarPainelInstalacoes() {
    const hoje = new Date();
    if (hoje.getDate() <= 10) {
        let mesAnterior = hoje.getMonth() - 1; 
        let anoAnterior = hoje.getFullYear();
        if (mesAnterior < 0) { mesAnterior = 11; anoAnterior--; }

        const vendasAnt = DB.ativacoes.filter(a => stageVendaPertenceSessao(a) && a.status === 'Aprovado' && a.finalizada !== false);
        
        const vendasAntMes = vendasAnt.filter(v => {
            const p = v.data.split('/');
            return p.length === 3 && parseInt(p[2]) === anoAnterior && parseInt(p[1]) === (mesAnterior + 1);
        });
        
        document.getElementById('instaladosCountVendedor').textContent = vendasAntMes.filter(v => v.instalacaoStatus === 'Instalado').length;
        document.getElementById('canceladosCountVendedor').textContent = vendasAntMes.filter(v => v.instalacaoStatus === 'Cancelado').length;
        document.getElementById('painelInstalacoesAnterior').style.display = 'block';
    } else { 
        document.getElementById('painelInstalacoesAnterior').style.display = 'none'; 
    }
}

function buscarCep() {
    const cepInput = document.getElementById('vCep');
    const cep = cepInput.value.replace(/\D/g, '');
    
    if (cep.length !== 8) {
        alert('Digite um CEP com 8 dígitos.');
        return;
    }

    fetch('https://viacep.com.br/ws/' + cep + '/json/')
        .then(r => r.json())
        .then(d => {
            if (d.erro) {
                alert('❌ CEP não encontrado. Preencha os dados manualmente.');
                return;
            }
            
            document.getElementById('vLogradouro').value = d.logradouro || '';
            document.getElementById('vBairro').value = d.bairro || '';
            document.getElementById('vCidade').value = d.localidade || '';
            document.getElementById('vUf').value = d.uf || '';
            
            document.getElementById('vNumero').focus();
        })
        .catch(() => {
            alert('❌ Erro de rede ao buscar CEP. Preencha os dados manualmente.');
        });
}

// ===== DASHBOARD ADMIN =====
function obterVendasAprovadas() { return stageDeduplicarVendas(DB.ativacoes.filter(a => a.status === 'Aprovado' && a.finalizada !== false)); }
function obterVendasAprovadasHoje() { return obterVendasAprovadas().filter(a => a.data === hojeBR()); }
function obterVendasAprovadasMesAtual() {
    const hoje = new Date();
    return obterVendasAprovadas().filter(a => {
        const p = a.data.split('/');
        return p.length === 3 && parseInt(p[2]) === hoje.getFullYear() && parseInt(p[1]) === hoje.getMonth()+1;
    });
}
function gerarDadosVendas() { return obterVendasAprovadasHoje().map(v => ({ id: v.id, vendedor_id: v.vendedor_id, vendedor_nome: v.vendedorNome, plano: v.produto, valor: parseFloat(v.valor)||0, data: v.data })); }

function renderizarDashboardLocal() {
    const vendasMes = obterVendasAprovadasMesAtual();
    const realizado = vendasMes.length;
    const metaMensal = DB.metas.mensalEmpresa || DB.metas.mensalVendas || 150;
    const pct = Math.min((realizado/metaMensal)*100,100).toFixed(1);

    const metaMensalCard = document.getElementById('metaMensalCard');
    const realizadoMeta = document.getElementById('realizadoMeta');
    const faltamMeta = document.getElementById('faltamMeta');
    const percentualMeta = document.getElementById('percentualMeta');
    const barraLiquida = document.getElementById('barraLiquida');

    if (metaMensalCard) metaMensalCard.textContent = metaMensal;
    if (realizadoMeta) realizadoMeta.textContent = realizado;
    if (faltamMeta) faltamMeta.textContent = Math.max(metaMensal-realizado,0);
    if (percentualMeta) percentualMeta.textContent = pct+'%';
    if (barraLiquida) barraLiquida.style.width = pct+'%';

    carregarVendasDiarias();
    mostrarComparativo(comparativoAtual);
}

let stageDashboardEmAndamento = null;

async function carregarDashboard() {
    if (stageDashboardEmAndamento) return stageDashboardEmAndamento;

    stageDashboardEmAndamento = (async () => {
        await sincronizarOperacionalDaNuvem(false);
        renderizarDashboardLocal();
    })();

    try {
        await stageDashboardEmAndamento;
    } finally {
        stageDashboardEmAndamento = null;
    }
}

function carregarVendasDiarias() {
    const hoje = new Date();
    document.getElementById('dataVendasDiarias').textContent = hoje.toLocaleDateString('pt-BR',{weekday:'long',day:'numeric',month:'long'});
    const vendasHoje = gerarDadosVendas();
    const meta = DB.metas.diariaEmpresa || DB.metas.diariaVendas || 10;
    document.getElementById('totalVendasHoje').textContent = vendasHoje.length;
    const pctD = Math.min((vendasHoje.length/meta)*100,100).toFixed(1);
    document.getElementById('barraLiquidaDiaria').style.width = pctD+'%';
    document.getElementById('realizadoMetaDiaria').textContent = vendasHoje.length;
    document.getElementById('faltamMetaDiaria').textContent = Math.max(meta-vendasHoje.length,0);
    document.getElementById('metaDiaria').textContent = meta;
    const ranking = {};
    vendasHoje.forEach(v => { if(!ranking[v.vendedor_id]) ranking[v.vendedor_id]={nome:v.vendedor_nome,vendas:0}; ranking[v.vendedor_id].vendas++; });
    const arr = Object.values(ranking).sort((a,b)=>b.vendas-a.vendas);
    document.getElementById('rankingVendedores').innerHTML = arr.length ? arr.map((r,i)=>{ const m=i===0?'🥇':i===1?'🥈':i===2?'🥉':i+1; return '<div class="ranking-item"><div class="ranking-posicao">'+m+'</div><div class="ranking-info"><span class="ranking-nome">'+r.nome+'</span><span class="ranking-vendas">'+r.vendas+' vendas</span></div><span class="ranking-pontos">'+r.vendas+'</span></div>'; }).join('') : '<p>Nenhuma venda hoje</p>';
}

function mostrarComparativo(tipo) {
    comparativoAtual = tipo;
    document.querySelectorAll('.btn-compare').forEach(b=>b.classList.remove('active'));
    document.getElementById(tipo==='diario'?'btnDiario':'btnMensal').classList.add('active');
    document.getElementById('comparativoDiario').style.display = tipo==='diario'?'block':'none';
    document.getElementById('comparativoMensal').style.display = tipo==='mensal'?'block':'none';
    if(tipo==='diario') carregarComparativoDiario(); else carregarComparativoMensal();
}

function carregarComparativoDiario() {
    const hoje = new Date();
    document.getElementById('compDataHoje').textContent = hoje.toLocaleDateString('pt-BR',{day:'numeric',month:'long'});
    const dp = new Date(hoje); dp.setDate(hoje.getDate()-1);
    document.getElementById('compDataPassado').textContent = dp.toLocaleDateString('pt-BR',{day:'numeric',month:'long'});
    const vH = gerarDadosVendas(), vP = gerarVendasDiaPassado();
    document.getElementById('compVendasHoje').textContent = vH.length;
    document.getElementById('compVendasPassado').textContent = vP.length;
    const dif = vH.length - vP.length;
    const diffEl = document.getElementById('compDiferencaDiario');
    diffEl.className = 'comp-diferenca '+(dif>0?'positivo':dif<0?'negativo':'positivo');
    diffEl.innerHTML = dif>0?'📈 '+dif+' a mais ('+((dif/Math.max(vP.length,1))*100).toFixed(1)+'%)':dif<0?'📉 '+Math.abs(dif)+' a menos ('+((Math.abs(dif)/Math.max(vP.length,1))*100).toFixed(1)+'%)':'➡️ Mesmo número';
    const rank = {}; vH.forEach(v=>{if(!rank[v.vendedor_id]) rank[v.vendedor_id]={nome:v.vendedor_nome,vendas:0}; rank[v.vendedor_id].vendas++;});
    const melhor = Object.values(rank).sort((a,b)=>b.vendas-a.vendas)[0];
    document.getElementById('destaqueDiario').innerHTML = melhor?'<div class="destaque-card"><div class="destaque-icon">🏆</div><div><div class="destaque-nome">'+melhor.nome+'</div><div class="destaque-info">'+melhor.vendas+' vendas</div></div></div>':'<p style="color:rgba(255,255,255,0.4);">Nenhum vendedor</p>';
    carregarComparacaoProdutos(vH,vP,'compProdutosDiario');
}

function carregarComparativoMensal() {
    const hoje = new Date();
    const meses = ['Janeiro','Fevereiro','Março','Abril','Maio','Junho','Julho','Agosto','Setembro','Outubro','Novembro','Dezembro'];
    document.getElementById('compMesAtual').textContent = meses[hoje.getMonth()];
    document.getElementById('compMesPassado').textContent = meses[hoje.getMonth()===0?11:hoje.getMonth()-1];
    const vA = gerarVendasMesAtual(), vAnt = gerarVendasMesAnterior();
    document.getElementById('compVendasMesAtual').textContent = vA.length;
    document.getElementById('compVendasMesAnterior').textContent = vAnt.length;
    const dif = vA.length - vAnt.length;
    const diffEl = document.getElementById('compDiferencaMensal');
    diffEl.className = 'comp-diferenca '+(dif>0?'positivo':dif<0?'negativo':'positivo');
    diffEl.innerHTML = dif>0?'📈 '+dif+' a mais ('+((dif/Math.max(vAnt.length,1))*100).toFixed(1)+'%)':dif<0?'📉 '+Math.abs(dif)+' a menos ('+((Math.abs(dif)/Math.max(vAnt.length,1))*100).toFixed(1)+'%)':'➡️ Mesmo número';
    const rank = {}; vA.forEach(v=>{if(!rank[v.vendedor_id]) rank[v.vendedor_id]={nome:v.vendedor_nome,vendas:0}; rank[v.vendedor_id].vendas++;});
    const melhor = Object.values(rank).sort((a,b)=>b.vendas-a.vendas)[0];
    document.getElementById('destaqueMensal').innerHTML = melhor?'<div class="destaque-card"><div class="destaque-icon">🏆</div><div><div class="destaque-nome">'+melhor.nome+'</div><div class="destaque-info">'+melhor.vendas+' vendas</div></div></div>':'<p style="color:rgba(255,255,255,0.4);">Nenhum vendedor</p>';
    carregarComparacaoProdutos(vA,vAnt,'compProdutosMensal');
    const meta = DB.metas.mensalEmpresa||DB.metas.mensalVendas||150, real = vA.length, pct = Math.min((real/meta)*100,100).toFixed(1);
    document.getElementById('metaMensalValor').textContent = meta;
    document.getElementById('metaMensalRealizado').textContent = real;
    document.getElementById('metaMensalPct').textContent = pct+'%';
    document.getElementById('metaMensalProgresso').style.width = pct+'%';
}

function carregarComparacaoProdutos(vAtual,vPassado,containerId) {
    const container = document.getElementById(containerId);
    const planos = DB.produtos.length ? DB.produtos.map(p => p.nome) : ['Básico','Empresarial','Premium','Ultra'];
    const maxV = Math.max(...planos.map(p=>Math.max(vAtual.filter(v=>v.plano===p).length,vPassado.filter(v=>v.plano===p).length,1)),1);
    container.innerHTML = planos.map(p=>{
        const qA=vAtual.filter(v=>v.plano===p).length,qP=vPassado.filter(v=>v.plano===p).length;
        return '<div class="comp-produto-item"><span class="comp-produto-nome">'+p+'</span><div class="comp-produto-barras"><div class="comp-produto-atual" style="width:'+(qA/maxV*100)+'%;min-width:'+(qA>0?'25px':'0')+'">'+(qA>0?qA:'')+'</div><div class="comp-produto-passado" style="width:'+(qP/maxV*100)+'%;min-width:'+(qP>0?'25px':'0')+'">'+(qP>0?qP:'')+'</div></div></div>';
    }).join('');
}

function gerarVendasDiaPassado() { const dp=new Date(); dp.setDate(dp.getDate()-1); const d=dataParaBR(dp); return obterVendasAprovadas().filter(a=>a.data===d).map(v=>({id:v.id,vendedor_id:v.vendedor_id,vendedor_nome:v.vendedorNome,plano:v.produto,valor:parseFloat(v.valor)||0,data:v.data})); }
function gerarVendasMesAnterior() { const h=new Date(); let m=h.getMonth(),a=h.getFullYear(); if(m===0){m=12;a--;} return obterVendasAprovadas().filter(v=>{const p=v.data.split('/');return p.length===3&&parseInt(p[2])===a&&parseInt(p[1])===m;}).map(v=>({id:v.id,vendedor_id:v.vendedor_id,vendedor_nome:v.vendedorNome,plano:v.produto,valor:parseFloat(v.valor)||0,data:v.data})); }
function gerarVendasMesAtual() { return obterVendasAprovadasMesAtual().map(v=>({id:v.id,vendedor_id:v.vendedor_id,vendedor_nome:v.vendedorNome,plano:v.produto,valor:parseFloat(v.valor)||0,data:v.data})); }

// ===== NAVEGAÇÃO ADMIN =====
function mostrarSecao(secao) {
    document.querySelectorAll('.section-active,.section-hidden').forEach(s=>{s.style.display='none';s.className='section-hidden';});
    const el=document.getElementById('secao-'+secao); if(el){el.style.display='block';el.className='section-active';}
    document.querySelectorAll('.nav-item').forEach(a=>a.classList.remove('active'));
    const nav=document.querySelector('[data-section="'+secao+'"]'); if(nav)nav.classList.add('active');
    document.getElementById('tituloSecao').innerHTML = {dashboard:'📊 Dashboard',cadastro:'👥 Cadastro',ativacoes:'⚡ Ativações',vendasAprovadas:'✅ Vendas Aprovadas',relatorios:'📈 Relatórios',metas:'🎯 Metas',promocoes:'🏆 Promoções'}[secao]||secao;

    // Renderiza imediatamente com o último snapshot confirmado; rede atualiza depois.
    if(secao==='dashboard') renderizarDashboardLocal();
    if(secao==='cadastro') carregarUsuarios();
    if(secao==='ativacoes'){paginaAtualAtivacoes=1;carregarAtivacoes(1);}
    if(secao==='vendasAprovadas'){paginaAtualVendasAprovadas=1;carregarVendasAprovadas(1);}
    if(secao==='relatorios') carregarRelatoriosLocal();
    if(secao==='metas') carregarMetas();
    if(secao==='promocoes') carregarPromocoes();

    stageSincronizarSeMudou(false).then(()=>{
        if(secao==='dashboard') renderizarDashboardLocal();
        if(secao==='cadastro') carregarUsuarios();
        if(secao==='ativacoes') carregarAtivacoes(paginaAtualAtivacoes);
        if(secao==='vendasAprovadas') carregarVendasAprovadas(paginaAtualVendasAprovadas);
        if(secao==='relatorios') carregarRelatoriosLocal();
        if(secao==='metas') carregarMetas();
        if(secao==='promocoes') carregarPromocoes();
    }).catch(()=>{});
}


// ===== CADASTRO DE USUÁRIOS =====
function carregarUsuarios() {
    const agora=new Date();
    DB.usuarios=DB.usuarios.filter(u=>{if(u.deletedAt){return(agora-new Date(u.deletedAt))/(1000*60*60*24)<=15;}return true;});
    salvarDB();
    const usuarios=DB.usuarios.filter(u=>!u.deletedAt);
    const tabela=document.getElementById('tabelaUsuarios'); if(!tabela)return;
    tabela.innerHTML=usuarios.map(u=>'<tr>'+
        '<td><strong>'+u.nome+'</strong><button onclick="abrirModalEditarPorUsuario(\''+u.usuario+'\')" style="background:none;border:none;color:var(--primary-light);cursor:pointer;margin-left:8px;"><i class="fas fa-pencil-alt"></i></button></td>'+
        '<td>@'+u.usuario+'</td><td>'+u.email+'</td><td><span class="badge-cat">'+(u.categoria==='admin'?'👑 Admin':'💼 Vendedor')+'</span></td>'+
        '<td>'+(u.equipe||'Geral')+'</td><td class="'+(u.ativo?'status-ativo':'')+'">'+(u.ativo?'● Ativo':'○ Inativo')+'</td>'+
        '<td><button onclick="toggleUsuario('+u.id+')" style="background:'+(u.ativo?'rgba(255,71,87,0.2)':'rgba(46,213,115,0.2)')+';border:1px solid '+(u.ativo?'rgba(255,71,87,0.3)':'rgba(46,213,115,0.3)')+';color:white;padding:6px 12px;border-radius:8px;cursor:pointer;font-size:12px;">'+(u.ativo?'🔒 Desativar':'🔓 Ativar')+'</button>'+
        '<button onclick="excluirUsuario('+u.id+')" style="background:rgba(255,71,87,0.3);border:1px solid rgba(255,71,87,0.5);color:white;padding:6px 12px;border-radius:8px;cursor:pointer;font-size:12px;margin-left:5px;"><i class="fas fa-trash"></i> Excluir</button></td></tr>').join('');
    const cont=document.getElementById('contadorLixeira'); if(cont)cont.textContent=DB.usuarios.filter(u=>u.deletedAt).length;
}

function carregarDropdownAtivadoPor() {
    const select=document.getElementById('infoAtivadoPor'); if(!select)return;
    const venda=findAtivacaoById(vendaSendoVisualizada);
    const sel=venda?venda.ativadoPor||'':'';
    select.innerHTML='<option value="">Selecione</option>'+DB.usuarios.filter(u=>u.ativo&&!u.deletedAt).map(u=>'<option value="'+u.nome+'" '+(sel===u.nome?'selected':'')+'>'+u.nome+'</option>').join('');
}

function mostrarFormCadastro(){document.getElementById('formCadastro').style.display='block';}

async function cadastrarUsuario(){
    const n=document.getElementById('nomeUsuario').value.trim();
    const u=document.getElementById('usuarioUsuario').value.trim();
    const senha=document.getElementById('senhaUsuario').value.trim();
    const e=document.getElementById('emailUsuario').value.trim();
    const cat=document.getElementById('categoriaUsuario').value;
    const eq=document.getElementById('equipeUsuario').value.trim();
    if(!n||!u||!senha||!e)return alert('Preencha todos os campos!');
    if(DB.usuarios.find(x=>stageNormalizarTexto(x.usuario)===stageNormalizarTexto(u)&&!x.deletedAt))return alert('Usuário já existe!');

    const btn = document.querySelector('#formCadastro .btn-glass-primary');
    const original = btn ? btn.innerHTML : '';
    if (btn) { btn.disabled = true; btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Salvando...'; }

    try {
        const resp = await fetchFromGS('adicionarUsuario', {
            nome:n, usuario:u, senha, email:e, categoria:cat,
            equipe:cat==='admin'?'Gestão':(eq||'Geral'), status:'LIBERADO'
        }, {cache:false,dedupe:false,retries:0,timeoutMs:12000});

        if(!resp || !resp.ok) throw new Error((resp&&resp.erro)||'Servidor não confirmou o cadastro.');

        const existente = DB.usuarios.find(x=>stageNormalizarTexto(x.usuario)===stageNormalizarTexto(u));
        if (!existente) DB.usuarios.push({
            id:Number(resp.id)||Date.now(), nome:n, usuario:u, senha:'', email:e,
            categoria:cat, tipo:cat, ativo:true, deletedAt:null,
            equipe:cat==='admin'?'Gestão':(eq||'Geral')
        });
        salvarDB(true);
        stageMarcarSyncNecessaria('configuracao');
        stageSincronizarSeMudou(false).catch(()=>{});

        document.getElementById('formCadastro').style.display='none';
        ['nomeUsuario','usuarioUsuario','senhaUsuario','emailUsuario','equipeUsuario'].forEach(id=>{const el=document.getElementById(id);if(el)el.value='';});
        carregarUsuarios();
        alert(resp.jaExistia ? '✅ Usuário já estava cadastrado no servidor.' : '✅ Usuário cadastrado!');
    } catch(err) {
        console.error('Cadastro de usuário:', err);
        alert('❌ Não foi possível confirmar o cadastro no servidor.\n' + (err&&err.message?err.message:String(err)));
    } finally {
        if (btn) { btn.disabled = false; btn.innerHTML = original || '<i class="fas fa-save"></i> Salvar'; }
    }
}

async function toggleUsuario(id) {
    const u = DB.usuarios.find(u => Number(u.id) === Number(id));
    if (!u) return;
    const novoStatus = u.ativo ? 'BLOQUEADO' : 'LIBERADO';
    try {
        const resp = await fetchFromGS('editarUsuario', {
            usuarioAntigo:u.usuario, nome:u.nome, usuario:u.usuario, email:u.email,
            categoria:u.categoria||'vendedor', equipe:u.equipe||'Geral', status:novoStatus, senha:''
        }, {cache:false,dedupe:false,retries:0,timeoutMs:12000});
        if (!resp || !resp.ok) throw new Error((resp&&resp.erro)||'Falha ao atualizar status.');
        u.ativo = novoStatus === 'LIBERADO';
        salvarDB(true); carregarUsuarios();
        stageMarcarSyncNecessaria('configuracao'); stageSincronizarSeMudou(false).catch(()=>{});
    } catch(err) { console.error(err); alert('❌ Não foi possível atualizar o status no servidor.'); }
}

async function excluirUsuario(id){
    const u=DB.usuarios.find(u=>Number(u.id)===Number(id)); if(!u)return;
    if(!confirm('⚠️ Excluir "'+u.nome+'"?'))return;
    try{
        const resp=await fetchFromGS('removerUsuario',{usuario:u.usuario},{cache:false,dedupe:false,retries:0,timeoutMs:12000});
        if(!resp||!resp.ok) throw new Error((resp&&resp.erro)||'Falha ao excluir.');
        DB.usuarios=DB.usuarios.filter(x=>Number(x.id)!==Number(id));
        salvarDB(true); carregarUsuarios();
        stageMarcarSyncNecessaria('configuracao'); stageSincronizarSeMudou(false).catch(()=>{});
        alert('✅ Excluído e confirmado no servidor!');
    }catch(err){ console.error(err); alert('❌ Erro de comunicação. O usuário não foi removido localmente.'); }
}

function abrirModalEditarPorUsuario(usuario){const u=DB.usuarios.find(u=>stageNormalizarTexto(u.usuario)===stageNormalizarTexto(usuario)&&!u.deletedAt);if(!u){alert('Não encontrado.');return;}abrirModalEditar(u.id);}

function abrirModalEditar(id){
    stageSincronizarSeMudou(false).catch(()=>{});
    const u=DB.usuarios.find(u=>Number(u.id)===Number(id)&&!u.deletedAt);
    if(!u){alert('Não encontrado.');carregarUsuarios();return;}
    document.getElementById('editUsuarioId').value=u.id;
    document.getElementById('editUsuarioId').dataset.loginOriginal=u.usuario;
    document.getElementById('editNomeUsuario').value=u.nome;
    document.getElementById('editLoginUsuario').value=u.usuario;
    document.getElementById('editEmailUsuario').value=u.email;
    document.getElementById('editCategoriaUsuario').value=u.categoria||u.tipo;
    document.getElementById('editSenhaUsuario').value='';
    document.getElementById('editEquipeUsuario').value=u.equipe||'';
    document.getElementById('modalEditarUsuario').style.display='flex';
}

function fecharModalEditar(){document.getElementById('modalEditarUsuario').style.display='none';}

async function salvarEdicaoUsuario(){
    const id=parseInt(document.getElementById('editUsuarioId').value,10);
    const idEl=document.getElementById('editUsuarioId');
    const loginOriginal=(idEl.dataset.loginOriginal||'').trim();
    const nome=document.getElementById('editNomeUsuario').value.trim();
    const usuario=document.getElementById('editLoginUsuario').value.trim();
    const email=document.getElementById('editEmailUsuario').value.trim();
    const categoria=document.getElementById('editCategoriaUsuario').value;
    const novaSenha=document.getElementById('editSenhaUsuario').value.trim();
    const equipe=document.getElementById('editEquipeUsuario').value.trim();
    if(!nome||!usuario||!email)return alert('Preencha nome, usuário e email.');

    const u=DB.usuarios.find(x=>Number(x.id)===Number(id)&&!x.deletedAt)
        || DB.usuarios.find(x=>stageNormalizarTexto(x.usuario)===stageNormalizarTexto(loginOriginal)&&!x.deletedAt);
    if(!u){alert('Usuário não encontrado.');return;}
    const duplicado=DB.usuarios.find(x=>!x.deletedAt && Number(x.id)!==Number(u.id) && stageNormalizarTexto(x.usuario)===stageNormalizarTexto(usuario));
    if(duplicado)return alert('Login já existe.');

    try{
        const resp=await fetchFromGS('editarUsuario',{
            usuarioAntigo:loginOriginal||u.usuario, nome,usuario,senha:novaSenha,email,categoria,
            equipe:categoria==='admin'?'Gestão':(equipe||'Geral'), status:u.ativo?'LIBERADO':'BLOQUEADO'
        },{cache:false,dedupe:false,retries:0,timeoutMs:12000});
        if(!resp||!resp.ok)throw new Error((resp&&resp.erro)||'Servidor não confirmou a edição.');

        u.nome=nome; u.usuario=usuario; u.email=email; u.categoria=categoria; u.tipo=categoria;
        u.equipe=categoria==='admin'?'Gestão':(equipe||'Geral');
        salvarDB(true); carregarUsuarios(); fecharModalEditar();
        stageMarcarSyncNecessaria('configuracao'); stageSincronizarSeMudou(false).catch(()=>{});
        alert('✅ Usuário atualizado!');
    }catch(err){ console.error(err); alert('❌ Não foi possível salvar a alteração.\n'+(err&&err.message?err.message:String(err))); }
}

function toggleLixeira(){const l=document.getElementById('lixeiraUsuarios');if(l.style.display==='none'||l.style.display===''){carregarLixeira();l.style.display='block';}else l.style.display='none';}
function carregarLixeira(){
    const agora=new Date(); const lixeira=DB.usuarios.filter(u=>u.deletedAt);
    document.getElementById('contadorLixeira').textContent=lixeira.length;
    const tabela=document.getElementById('tabelaLixeira');
    if(!lixeira.length){tabela.innerHTML='<tr><td colspan="7" style="text-align:center;">Lixeira vazia</td></tr>';return;}
    tabela.innerHTML=lixeira.map(v=>{const dias=Math.ceil(15-((agora-new Date(v.deletedAt))/(1000*60*60*24)));
        return '<tr><td><strong>'+v.nome+'</strong></td><td>@'+v.usuario+'</td><td>'+v.email+'</td><td><span class="badge-cat">'+(v.categoria==='admin'?'👑 Admin':'💼 Vendedor')+'</span></td><td>'+(v.equipe||'Geral')+'</td><td style="color:#ffa502;">'+dias+' dia(s)</td><td><button onclick="recuperarUsuario('+v.id+')" style="background:rgba(46,213,115,0.2);border:1px solid rgba(46,213,115,0.3);color:#2ed573;padding:6px 12px;border-radius:8px;"><i class="fas fa-undo"></i> Recuperar</button><button onclick="excluirPermanentemente('+v.id+')" style="background:rgba(255,71,87,0.2);border:1px solid rgba(255,71,87,0.3);color:#ff4757;padding:6px 12px;border-radius:8px;margin-left:5px;"><i class="fas fa-times-circle"></i> Excluir</button></td></tr>';
    }).join('');
}
function recuperarUsuario(id){const u=DB.usuarios.find(u=>u.id===id);if(u){u.deletedAt=null;u.ativo=true;salvarDB();carregarUsuarios();carregarLixeira();}}
function excluirPermanentemente(id){const u=DB.usuarios.find(u=>u.id===id);if(u&&confirm('Excluir "'+u.nome+'"?')){DB.usuarios=DB.usuarios.filter(u=>u.id!==id);salvarDB();carregarUsuarios();carregarLixeira();}}

// ===== RELATÓRIOS =====
function carregarRelatoriosLocal(){
    const periodo=document.getElementById('filtroPeriodo').value; let dA,dAnt;
    if(periodo==='diario'){dA=gerarDadosVendas();dAnt=gerarVendasDiaPassado();}
    else if(periodo==='quinzena'){dA=gerarVendasQuinzenaAtual();dAnt=gerarVendasQuinzenaAnterior();}
    else{dA=gerarVendasMesAtual();dAnt=gerarVendasMesAnterior();}
    carregarComparativoProdutosRelatorio(dA,dAnt);
    carregarVendasPorVendedorRelatorio(dA,dAnt);
    carregarVendasPorEquipeRelatorio(dA,dAnt);
    carregarRankingRelatorio(dA);
}
async function carregarRelatorios(){ carregarRelatoriosLocal(); stageSincronizarSeMudou(false).then(carregarRelatoriosLocal).catch(()=>{}); }
function gerarVendasQuinzenaAtual(){const h=new Date();const todas=gerarVendasMesAtual();if(h.getDate()<=15)return todas.filter(v=>{const p=v.data.split('/');return p.length===3&&parseInt(p[0])>=1&&parseInt(p[0])<=15;});else return todas.filter(v=>{const p=v.data.split('/');return p.length===3&&parseInt(p[0])>=16;});}
function gerarVendasQuinzenaAnterior(){return[];}

function carregarComparativoProdutosRelatorio(atual,anterior){
    const produtos=DB.produtos.length ? DB.produtos.map(p=>p.nome) : ['Básico','Empresarial','Premium','Ultra'];
    let h='<table><thead><tr><th>Produto</th><th>Período Atual</th><th>Período Anterior</th><th>Variação</th></tr></thead><tbody>';
    produtos.forEach(p=>{const qA=atual.filter(v=>v.plano===p).length,qAnt=anterior.filter(v=>v.plano===p).length;const variacao=qAnt>0?(((qA-qAnt)/qAnt)*100).toFixed(1):(qA>0?100:0);h+='<tr><td><strong>'+p+'</strong></td><td>'+qA+'</td><td>'+qAnt+'</td><td style="color:'+(variacao>=0?'#2ed573':'#ff4757')+'">'+(variacao>=0?'+'+variacao:variacao)+'%</td></tr>';});
    h+='</tbody></table>'; document.getElementById('tabelaComparativaProdutos').innerHTML=h;
}
function carregarVendasPorVendedorRelatorio(atual,anterior){
    const vendedores=DB.usuarios.filter(u=>u.tipo==='vendedor'&&!u.deletedAt);
    const dados=vendedores.map(v=>({nome:v.nome,atual:atual.filter(vd=>stageVendaPertenceUsuario(vd,v)).length,anterior:anterior.filter(vd=>stageVendaPertenceUsuario(vd,v)).length})).sort((a,b)=>b.atual-a.atual);
    let h='<table><thead><tr><th>Vendedor</th><th>Atual</th><th>Anterior</th><th>% Variação</th></tr></thead><tbody>';
    dados.forEach(d=>{const v=d.anterior>0?(((d.atual-d.anterior)/d.anterior)*100).toFixed(1):(d.atual>0?100:0);h+='<tr><td>'+d.nome+'</td><td>'+d.atual+'</td><td>'+d.anterior+'</td><td style="color:'+(v>=0?'#2ed573':'#ff4757')+'">'+(v>=0?'+'+v:v)+'%</td></tr>';});
    h+='</tbody></table>'; document.getElementById('tabelaVendedoresRelatorio').innerHTML=h;
    const ctx=document.getElementById('graficoVendedores').getContext('2d');
    if(graficoVendedoresInstance)graficoVendedoresInstance.destroy();
    graficoVendedoresInstance=new Chart(ctx,{type:'bar',data:{labels:dados.map(d=>d.nome),datasets:[{label:'Vendas Atual',data:dados.map(d=>d.atual),backgroundColor:'#e74c3c',borderRadius:5},{label:'Período Anterior',data:dados.map(d=>d.anterior),backgroundColor:'#555',borderRadius:5}]},options:{responsive:true,plugins:{legend:{labels:{color:'#fff'}}},scales:{y:{beginAtZero:true,ticks:{color:'#fff'},grid:{color:'rgba(255,255,255,0.1)'}},x:{ticks:{color:'#fff'},grid:{display:false}}}}});
}
function carregarVendasPorEquipeRelatorio(atual,anterior){
    const equipes={}; DB.usuarios.filter(u=>u.tipo==='vendedor'&&!u.deletedAt).forEach(u=>{const eq=u.equipe||'Sem equipe';if(!equipes[eq])equipes[eq]={atual:0,anterior:0};});
    atual.forEach(v=>{const user=DB.usuarios.find(u=>stageVendaPertenceUsuario(v,u));const eq=user?user.equipe||'Sem equipe':'Sem equipe';if(!equipes[eq])equipes[eq]={atual:0,anterior:0};equipes[eq].atual++;});
    anterior.forEach(v=>{const user=DB.usuarios.find(u=>stageVendaPertenceUsuario(v,u));const eq=user?user.equipe||'Sem equipe':'Sem equipe';if(!equipes[eq])equipes[eq]={atual:0,anterior:0};equipes[eq].anterior++;});
    let h='<table><thead><tr><th>Equipe</th><th>Atual</th><th>Anterior</th><th>% Variação</th></tr></thead><tbody>';
    Object.entries(equipes).forEach(([nome,val])=>{const v=val.anterior>0?(((val.atual-val.anterior)/val.anterior)*100).toFixed(1):(val.atual>0?100:0);h+='<tr><td><strong>'+nome+'</strong></td><td>'+val.atual+'</td><td>'+val.anterior+'</td><td style="color:'+(v>=0?'#2ed573':'#ff4757')+'">'+(v>=0?'+'+v:v)+'%</td></tr>';});
    h+='</tbody></table>'; document.getElementById('tabelaEquipesRelatorio').innerHTML=h;
}
function carregarRankingRelatorio(atual){
    const vendedores=DB.usuarios.filter(u=>u.tipo==='vendedor'&&!u.deletedAt);
    const ranking=vendedores.map(v=>({nome:v.nome,vendas:atual.filter(vd=>stageVendaPertenceUsuario(vd,v)).length})).sort((a,b)=>b.vendas-a.vendas);
    const maxV=ranking[0]?ranking[0].vendas||1:1; let h='';
    ranking.forEach((v,i)=>{const m=i===0?'🥇':i===1?'🥈':i===2?'🥉':'';const pct=maxV>0?(v.vendas/maxV*100).toFixed(0):0;h+='<div class="ranking-item-relatorio"><div class="ranking-posicao-relatorio">'+(m||i+1)+'</div><div class="ranking-info-relatorio"><span class="ranking-nome-relatorio">'+v.nome+'</span><span class="ranking-detalhes-relatorio">'+v.vendas+' vendas</span><div class="barra-progresso-relatorio"><div class="barra-progresso-preenchimento" style="width:'+pct+'%"></div></div></div><div class="ranking-pontos-relatorio">'+v.vendas+'</div></div>';});
    document.getElementById('rankingRelatorio').innerHTML=h;
}

// ===== PDF =====
function gerarPDF() {
    const elemento = document.getElementById('relatorioPrint');
    if (!elemento) {
        alert('Nada para gerar PDF.');
        return;
    }

    const canvas = document.getElementById('graficoVendedores');
    if (canvas) {
        const img = document.createElement('img');
        img.src = canvas.toDataURL('image/png');
        img.style.width = '100%';
        img.style.height = 'auto';
        const graficoContainer = document.querySelector('#relatorioPrint .grafico-container');
        if (graficoContainer) {
            graficoContainer.innerHTML = '';
            graficoContainer.appendChild(img);
        }
    }

    const modal = document.getElementById('modalPDF');
    const conteudo = document.getElementById('conteudoPDF');
    conteudo.innerHTML = '';

    const container = document.createElement('div');
    container.style.background = '#ffffff';
    container.style.color = '#000000';
    container.style.padding = '20px';
    container.style.width = '100%';
    container.appendChild(elemento.cloneNode(true));

    container.querySelectorAll('*').forEach(el => {
        if (el.style) {
            el.style.color = '#000000';
            el.style.background = 'transparent';
        }
        if (el.tagName === 'TABLE') {
            el.style.borderCollapse = 'collapse';
            el.style.width = '100%';
        }
        if (el.tagName === 'TH' || el.tagName === 'TD') {
            el.style.border = '1px solid #cccccc';
            el.style.padding = '6px';
        }
        if (el.tagName === 'TH') {
            el.style.background = '#f0f0f0';
            el.style.fontWeight = 'bold';
        }
    });

    conteudo.appendChild(container);
    modal.style.display = 'flex';

    html2pdf().set({
        margin: 0.5,
        filename: 'Relatorio_Vendas.pdf',
        image: { type: 'jpeg', quality: 0.98 },
        html2canvas: { scale: 2, useCORS: true, logging: true },
        jsPDF: { unit: 'in', format: 'a4', orientation: 'portrait' }
    }).from(conteudo).save().then(() => {
        fecharModalPDF();
    });
}
function fecharModalPDF() {
    const modal = document.getElementById('modalPDF');
    if (modal) modal.style.display = 'none';
}

// ===== METAS =====
function carregarMetas(){
    document.getElementById('metaDiariaVendas').value=DB.metas.diariaVendas||10;
    document.getElementById('metaQuinzenalVendas').value=DB.metas.quinzenalVendas||75;
    document.getElementById('metaMensalVendas').value=DB.metas.mensalVendas||150;
    const eld=document.getElementById('metaDiariaEmpresa'); if(eld)eld.value=DB.metas.diariaEmpresa||DB.metas.diariaVendas;
    const elq=document.getElementById('metaQuinzenalEmpresa'); if(elq)elq.value=DB.metas.quinzenalEmpresa||DB.metas.quinzenalVendas;
    const elm=document.getElementById('metaMensalEmpresa'); if(elm)elm.value=DB.metas.mensalEmpresa||DB.metas.mensalVendas;
    carregarSelectProdutos();
    document.getElementById('tabelaMetasProdutos').innerHTML=DB.metas.produtos.map(p=>'<tr><td>'+p.produto+'</td><td>'+p.diaria+'</td><td>'+p.quinzenal+'</td><td>'+p.mensal+'</td><td><button onclick="removerMetaProduto('+p.id+')" class="btn-glass-danger" style="padding:4px 10px;font-size:12px;"><i class="fas fa-trash"></i></button></td></tr>').join('');
    carregarMetasInstalacoes();
    document.getElementById('vendedorMetaInstalacao').innerHTML=DB.usuarios.filter(u=>u.tipo==='vendedor'&&u.ativo&&!u.deletedAt).map(u=>'<option value="'+u.id+'">'+u.nome+'</option>').join('');
    carregarTabelaProdutos(); carregarOpcoesVendaAdmin();
}
function carregarSelectProdutos(){
    const s=document.getElementById('produtoMetaSelect'); if(s)s.innerHTML=DB.produtos.map(p=>'<option value="'+p.nome+'">'+p.nome+'</option>').join('');
    const sv=document.getElementById('vPlano'); if(sv)sv.innerHTML='<option value="">Selecione o plano</option>'+DB.produtos.map(p=>'<option value="'+p.nome+'">'+p.nome+'</option>').join('');
}
function adicionarMetaProduto(){
    const produto = document.getElementById('produtoMetaSelect').value;
    const tipo = document.getElementById('tipoMetaProduto').value;
    const diaria = parseInt(document.getElementById('produtoDiaria').value) || 0;
    const quinzenal = parseInt(document.getElementById('produtoQuinzenal').value) || 0;
    const mensal = parseInt(document.getElementById('produtoMensal').value) || 0;
    if (!produto || diaria <= 0 || quinzenal <= 0 || mensal <= 0) return alert('Preencha todos os campos corretamente!');
    fetchFromGS('adicionarMetaProduto', { produto, tipo, diaria, quinzenal, mensal }).then(resp => {
        if (resp && resp.ok) {
            DB.metas.produtos.push({ id: resp.id, produto, diaria, quinzenal, mensal });
            salvarDB();
            carregarMetas();
            alert('✅ Meta de produto adicionada!');
        } else alert('Erro ao adicionar meta de produto.');
    }).catch(e => alert('Erro de comunicação.'));
}
function removerMetaProduto(id){
    if (!confirm('Remover esta meta?')) return;
    fetchFromGS('removerMetaProduto', { id }).then(resp => {
        if (resp && resp.ok) {
            DB.metas.produtos = DB.metas.produtos.filter(p => p.id !== id);
            salvarDB();
            carregarMetas();
        } else alert('Erro ao remover meta.');
    }).catch(e => alert('Erro de comunicação.'));
}
function adicionarMetaInstalacao(){
    const tipo = document.getElementById('tipoMetaInstalacao').value;
    const diaria = parseInt(document.getElementById('instalacaoDiaria').value) || 0;
    const quinzenal = parseInt(document.getElementById('instalacaoQuinzenal').value) || 0;
    const mensal = parseInt(document.getElementById('instalacaoMensal').value) || 0;
    if (diaria <= 0 || quinzenal <= 0 || mensal <= 0) return alert('Valores inválidos! Preencha todos os campos.');
    let entidade = '', entidadeId = null;
    if (tipo === 'vendedor') {
        const selVend = document.getElementById('vendedorMetaInstalacao');
        entidadeId = parseInt(selVend.value);
        const vend = DB.usuarios.find(u => u.id === entidadeId);
        entidade = vend ? vend.nome : 'Vendedor';
    } else { entidade = 'STAGE TELECOM'; entidadeId = 0; }
    fetchFromGS('adicionarMetaInstalacao', { tipo, entidade, entidadeId, diaria, quinzenal, mensal }).then(resp => {
        if (resp && resp.ok) {
            DB.metas.instalacoes.push({ id: resp.id, tipo, entidade, entidadeId, diaria, quinzenal, mensal });
            salvarDB();
            carregarMetas();
            alert('✅ Meta de instalação adicionada!');
        } else alert('Erro ao adicionar meta.');
    }).catch(e => { console.error(e); alert('Erro de comunicação.'); });
}
function removerMetaInstalacao(id){
    if (!confirm('Remover esta meta?')) return;
    fetchFromGS('removerMetaInstalacao', { id }).then(resp => {
        if (resp && resp.ok) {
            DB.metas.instalacoes = DB.metas.instalacoes.filter(i => i.id !== id);
            salvarDB();
            carregarMetas();
        } else alert('Erro ao remover meta.');
    }).catch(e => alert('Erro de comunicação.'));
}
async function salvarMetas(){
    const diaria=parseInt(document.getElementById('metaDiariaVendas').value)||10;
    const quinzenal=parseInt(document.getElementById('metaQuinzenalVendas').value)||75;
    const mensal=parseInt(document.getElementById('metaMensalVendas').value)||150;
    const eld=document.getElementById('metaDiariaEmpresa'),elq=document.getElementById('metaQuinzenalEmpresa'),elm=document.getElementById('metaMensalEmpresa');
    const diariaEmp=eld?(parseInt(eld.value)||diaria):diaria;
    const quinzenalEmp=elq?(parseInt(elq.value)||quinzenal):quinzenal;
    const mensalEmp=elm?(parseInt(elm.value)||mensal):mensal;
    try {
        const resp=await fetchFromGS('salvarMetasVendas',{diaria,quinzenal,mensal,diariaEmp,quinzenalEmp,mensalEmp},{cache:false,dedupe:false,retries:0,timeoutMs:12000});
        if(!resp||resp.ok!==true) throw new Error((resp&&resp.erro)||'Servidor não confirmou.');
        DB.metas.diariaVendas=diaria; DB.metas.quinzenalVendas=quinzenal; DB.metas.mensalVendas=mensal;
        DB.metas.diariaEmpresa=diariaEmp; DB.metas.quinzenalEmpresa=quinzenalEmp; DB.metas.mensalEmpresa=mensalEmp;
        salvarDB();
        stageInvalidarCacheRede();
        alert('✅ Metas atualizadas!');
    }catch(e){console.error(e);alert('❌ Não foi possível salvar as metas no servidor.');}
}


// ===== PRODUTOS =====
function carregarTabelaProdutos(){
    const t=document.getElementById('tabelaProdutos');if(!t)return;
    t.innerHTML='';
    t.insertAdjacentHTML('beforeend', DB.produtos.map((p,i)=>'<tr><td>'+p.nome+'</td><td><button onclick="editarProduto('+i+')" class="btn-glass-sm" style="margin-right:5px;"><i class="fas fa-edit"></i></button><button onclick="excluirProduto('+i+')" class="btn-glass-sm" style="background:rgba(255,71,87,0.2);border-color:#ff4757;color:#ff4757;"><i class="fas fa-trash"></i></button></td></tr>').join(''));
}
function adicionarProduto(){
    const nome = document.getElementById('novoProdutoNome').value.trim();
    if (!nome) return alert('Digite um nome para o produto.');
    if (DB.produtos.some(p => p.nome.toLowerCase() === nome.toLowerCase())) return alert('Produto já existe.');
    fetchFromGS('adicionarProduto', { nome }).then(resp => {
        if (resp && resp.ok) {
            DB.produtos.push({ id: resp.id, nome: nome });
            salvarDB();
            document.getElementById('novoProdutoNome').value = '';
            carregarTabelaProdutos();
            carregarSelectProdutos();
        } else alert('Erro ao adicionar produto na nuvem.');
    }).catch(e => { console.warn(e); alert('Erro de comunicação.'); });
}
function excluirProduto(index) {
    const produto = DB.produtos[index];
    if (!produto) return;
    if (!confirm('Remover produto "' + produto.nome + '"?')) return;
    fetchFromGS('removerProduto', { id: produto.id }).then(resp => {
        if (resp && resp.ok) {
            DB.produtos.splice(index, 1);
            salvarDB();
            carregarTabelaProdutos();
            carregarSelectProdutos();
        } else alert('Erro ao excluir produto.');
    }).catch(e => alert('Erro de comunicação.'));
}
function editarProduto(index) {
    const produto = DB.produtos[index];
    if (!produto) return;
    const novoNome = prompt('Novo nome:', produto.nome);
    if (novoNome && novoNome.trim() && novoNome.trim() !== produto.nome) {
        fetchFromGS('editarProduto', { id: produto.id, nome: novoNome.trim() }).then(resp => {
            if (resp && resp.ok) {
                DB.produtos[index].nome = novoNome.trim();
                salvarDB();
                carregarTabelaProdutos();
                carregarSelectProdutos();
            } else alert('Erro ao renomear produto.');
        }).catch(e => alert('Erro de comunicação.'));
    }
}

function carregarOpcoesVendaAdmin(){
    const vel=document.getElementById('opcoesVelocidade'); if(vel)vel.value=(DB.opcoesVenda.velocidades||[]).join(', ');
    const fp=document.getElementById('opcoesFormaPagamento'); if(fp)fp.value=(DB.opcoesVenda.formasPagamento||[]).join(', ');
    const val=document.getElementById('opcoesValor'); if(val)val.value=(DB.opcoesVenda.valores||[]).join(', ');
}
async function salvarOpcoesVenda(){
    const velRaw=document.getElementById('opcoesVelocidade').value;
    const fpRaw=document.getElementById('opcoesFormaPagamento').value;
    const valRaw=document.getElementById('opcoesValor').value;
    const novas={
        velocidades:velRaw.split(',').map(v=>v.trim()).filter(v=>v),
        formasPagamento:fpRaw.split(',').map(v=>v.trim()).filter(v=>v),
        valores:valRaw.split(',').map(v=>v.trim().replace(/R\$/gi,'').trim()).filter(v=>v!==''&&!isNaN(parseFloat(v.replace(',','.'))))
    };
    try{
        const resp=await fetchFromGS('salvarOpcoesVenda',{velocidades:novas.velocidades.join(','),formasPagamento:novas.formasPagamento.join(','),valores:novas.valores.join(',')},{cache:false,dedupe:false,retries:0,timeoutMs:12000});
        if(!resp||resp.ok!==true) throw new Error((resp&&resp.erro)||'Servidor não confirmou.');
        DB.opcoesVenda=novas;
        salvarDB();
        stageInvalidarCacheRede();
        alert('✅ Opções salvas!');
        carregarOpcoesVenda();
    }catch(e){console.error(e);alert('❌ Não foi possível salvar as opções no servidor.');}
}

function carregarOpcoesVenda(){
    const sv=document.getElementById('vVelocidade'); if(sv)sv.innerHTML='<option value="">Selecione</option>'+(DB.opcoesVenda.velocidades||[]).map(v=>'<option value="'+v+'">'+v+'</option>').join('');
    const sf=document.getElementById('vFormaPagamento'); if(sf)sf.innerHTML='<option value="">Selecione</option>'+(DB.opcoesVenda.formasPagamento||[]).map(v=>'<option value="'+v+'">'+v+'</option>').join('');
    const sval=document.getElementById('vValor'); if(sval)sval.innerHTML='<option value="">Selecione</option>'+(DB.opcoesVenda.valores||[]).map(v=>'<option value="'+v+'">R$ '+v+'</option>').join('');
}
function carregarMetasInstalacoes(){
    const tabelaInst = document.getElementById('tabelaMetasInstalacoes');
    tabelaInst.innerHTML='';
    tabelaInst.insertAdjacentHTML('beforeend', DB.metas.instalacoes.map(i => '<tr>' +
        '<td>' + (i.tipo === 'vendedor' ? 'Vendedor' : 'Empresa') + '</td>' +
        '<td>' + i.entidade + '</td>' +
        '<td>' + i.diaria + '</td>' +
        '<td>' + i.quinzenal + '</td>' +
        '<td>' + i.mensal + '</td>' +
        '<td><button onclick="removerMetaInstalacao(' + i.id + ')" class="btn-glass-danger" style="padding:4px 10px;font-size:12px;"><i class="fas fa-trash"></i></button></td>' +
    '</tr>').join(''));
}
function toggleMetaInstalacao(){document.getElementById('grupoVendedorInstalacao').style.display=document.getElementById('tipoMetaInstalacao').value==='vendedor'?'block':'none';}

// ===== PROMOÇÕES =====
function mostrarFormPromocao(){document.getElementById('formPromocao').style.display='block';}
function cadastrarPromocao(){
    const tipo=document.getElementById('tipoPromocao').value;
    const quantidade=parseInt(document.getElementById('quantidadePromocao').value)||0;
    const inicio=document.getElementById('inicioPromocao').value;
    const fim=document.getElementById('fimPromocao').value;
    const premio=document.getElementById('premioPromocao').value.trim();
    const descEl=document.getElementById('descricaoPromocao');
    const descricao=descEl?descEl.value.trim():'';
    if(!inicio||!fim||!premio||quantidade<=0)return alert('Preencha todos os campos!');
    fetchFromGS('adicionarPromocao',{tipo,quantidade,inicio,fim,premio,descricao}).then(resp=>{
        if(resp&&resp.ok){DB.promocoes.push({id:resp.id,tipo,quantidade,inicio,fim,premio,descricao,ativa:true,concluida:false,vencedores:[]});salvarDB();carregarPromocoes();document.getElementById('formPromocao').style.display='none';document.getElementById('premioPromocao').value='';if(descEl)descEl.value='';alert('✅ Promoção cadastrada!');}
        else alert('Erro ao cadastrar.');
    }).catch(e=>{console.error(e);alert('❌ Não foi possível cadastrar a promoção no servidor. Tente novamente.');});
}
function excluirPromocao(id){if(!confirm('Excluir?'))return;fetchFromGS('removerPromocao',{id}).then(resp=>{if(resp&&resp.ok){DB.promocoes=DB.promocoes.filter(p=>p.id!==id);salvarDB();carregarPromocoes();}}).catch(e=>alert('Erro.'));}
function carregarPromocoes(){
    const agora=new Date(); const t=document.getElementById('tabelaPromocoes'),dv=document.getElementById('promocoesVazia'); if(!t||!dv)return;
    DB.promocoes.forEach(p=>{const ini=new Date(p.inicio),fim=new Date(p.fim);if(agora<ini)p.status='⏳ Aguardando';else if(agora>=ini&&agora<=fim){p.status='▶️ Ativa';p.ativa=true;}else if(agora>fim&&!p.concluida){p.status='⏹️ Encerrada';p.ativa=false;verificarVencedoresPromocao(p);}});
    salvarDB();
    if(!DB.promocoes.length){t.innerHTML='';dv.style.display='block';}
    else{dv.style.display='none';t.innerHTML=DB.promocoes.map(p=>'<tr><td>'+p.tipo+'</td><td>'+p.quantidade+'</td><td>'+new Date(p.inicio).toLocaleString('pt-BR')+' → '+new Date(p.fim).toLocaleString('pt-BR')+'</td><td>'+p.premio+'</td><td>'+(p.status||'Ativa')+'</td><td><button onclick="excluirPromocao('+p.id+')" class="btn-glass-danger" style="padding:4px 10px;font-size:12px;"><i class="fas fa-trash"></i></button></td></tr>').join('');}
    renderBonusAtivoWidget();
}
function obterQuantidadePeriodo(vid, tipo, inicio, fim) {
    const usuario = DB.usuarios.find(u => Number(u.id) === Number(vid));
    const vendas = DB.ativacoes.filter(a => {
        if (a.status !== 'Aprovado') return false;
        if (usuario ? !stageVendaPertenceUsuario(a, usuario) : Number(a.vendedor_id) !== Number(vid)) return false;
        const dataVenda = parseDateBR(a.data);
        return dataVenda && dataVenda >= inicio && dataVenda <= fim;
    });
    if (tipo === 'vendas') return vendas.length;
    if (tipo === 'produtos') return vendas.reduce((acc, v) => acc + (v.produto ? 1 : 0), 0);
    if (tipo === 'instalacoes') return vendas.filter(v => v.instalacaoStatus === 'Instalado').length;
    return 0;
}
async function verificarVencedoresPromocao(promocao) {
    if (promocao.concluida || promocao._finalizando) return;
    promocao._finalizando = true;
    try {
        const inicio = new Date(promocao.inicio);
        const fim = new Date(promocao.fim);
        const vendedoresAtivos = DB.usuarios.filter(u => u.tipo === 'vendedor' && u.ativo);
        const ranking = vendedoresAtivos.map(v => ({
            id: v.id,
            nome: v.nome,
            quantidade: obterQuantidadePeriodo(v.id, promocao.tipo, inicio, fim)
        })).sort((a, b) => b.quantidade - a.quantidade);
        const vencedores = ranking.slice(0, promocao.quantidade).filter(v => v.quantidade > 0);
        if (!vencedores.length) return;

        const resp = await fetchFromGS('atualizarPromocao', {
            id: promocao.id, ativa: false, concluida: true, vencedores: JSON.stringify(vencedores)
        }, {cache:false,dedupe:false,retries:0,timeoutMs:12000});
        if (!resp || resp.ok !== true) throw new Error((resp && resp.erro) || 'Servidor não confirmou.');

        promocao.vencedores = vencedores;
        promocao.concluida = true;
        promocao.ativa = false;
        vencedores.forEach(v => {
            DB.notificacoes.push({
                userId: v.id,
                mensagem: `🏆 Parabéns! Você venceu a promoção "${promocao.premio}" com ${v.quantidade} ${promocao.tipo}!`,
                lida: false,
                data: new Date().toISOString()
            });
        });
        salvarDB();
        mostrarModalParabens(`Promoção "${promocao.premio}" finalizada! ${vencedores.length} vencedor(es).`);
    } catch (e) {
        console.error('Erro ao finalizar promoção:', e);
    } finally {
        delete promocao._finalizando;
    }
}

function verificarPromocoesAdmin(){const agora=new Date();DB.promocoes.forEach(p=>{if(p.ativa&&new Date(p.fim)<=agora&&!p.concluida)verificarVencedoresPromocao(p);});}
function mostrarModalParabens(msg){document.getElementById('parabensMensagem').textContent=msg;document.getElementById('modalParabens').style.display='flex';}
function verificarNotificacoesVendedor(){if(!sessao||sessao.tipo!=='vendedor')return;const np=DB.notificacoes.filter(n=>n.userId===sessao.id&&!n.lida);if(np.length>0){document.getElementById('parabensVendedorMensagem').textContent=np[0].mensagem;document.getElementById('modalParabensVendedor').style.display='flex';np[0].lida=true;salvarDB();}}

setInterval(()=>{if(sessao&&sessao.tipo==='admin')verificarPromocoesAdmin();if(sessao&&sessao.tipo==='vendedor')renderBonusAtivoWidget();},30000);

// ===== NOTIFICAÇÕES =====
function stageToast(mensagem, duracao = 5000) {
    const t = document.getElementById('toastNotificacao');
    const m = document.getElementById('toastMensagem');
    if (!t || !m) return;
    m.textContent = mensagem;
    t.style.display = 'flex';
    clearTimeout(stageToast._timer);
    stageToast._timer = setTimeout(() => { if (t) t.style.display = 'none'; }, duracao);
}
function fecharToast(){
    const t=document.getElementById('toastNotificacao');
    if(t)t.style.display='none';
}
function fecharBalãoNovaVenda(){
    const b=document.getElementById('balaoNovaVenda');
    if(b)b.style.display='none';
}
function tocarAlerta(){try{const AC=window.AudioContext||window.webkitAudioContext;const ctx=new AC();const o=ctx.createOscillator(),g=ctx.createGain();o.connect(g);g.connect(ctx.destination);o.type='sine';g.gain.setValueAtTime(0.3,ctx.currentTime);o.frequency.setValueAtTime(880,ctx.currentTime);g.gain.exponentialRampToValueAtTime(0.0001,ctx.currentTime+0.2);o.frequency.setValueAtTime(1100,ctx.currentTime+0.25);g.gain.setValueAtTime(0.3,ctx.currentTime+0.25);g.gain.exponentialRampToValueAtTime(0.0001,ctx.currentTime+0.45);o.start(ctx.currentTime);o.stop(ctx.currentTime+0.5);}catch(e){}}
function mostrarModalNovaVenda(){const ex=document.getElementById('modalNovaVenda');if(ex)ex.remove();const m=document.createElement('div');m.id='modalNovaVenda';m.className='modal-overlay';m.style.display='flex';m.style.zIndex='99999';m.innerHTML='<div class="modal-glass modal-parabens modal-vibrando" style="text-align:center;max-width:450px;"><div class="parabens-icon" style="font-size:64px;">🔔</div><h2 style="color:#ffd700;font-size:28px;">NOVA VENDA!</h2><p style="color:#fff;">Uma nova venda foi recebida.</p><button onclick="fecharModalNovaVenda()" class="btn-glass-primary" style="margin-top:20px;background:#ff4757;">Fechar</button></div>';document.body.appendChild(m);setTimeout(()=>fecharModalNovaVenda(),8000);}
function fecharModalNovaVenda(){const m=document.getElementById('modalNovaVenda');if(m)m.remove();}
function verificarNotificacaoPendente(){if(!sessao||sessao.tipo!=='vendedor')return;const np=DB.notificacoes.filter(n=>n.userId===sessao.id&&!n.lida);if(np.length>0)verificarNotificacoesVendedor();}

// ===== GERENCIAR STATUS =====
function abrirGerenciadorStatus(){carregarListaStatusFlags();document.getElementById('modalStatus').style.display='flex';stageSincronizarSeMudou(false).then(()=>carregarListaStatusFlags()).catch(()=>{});}
function fecharModalStatus(){document.getElementById('modalStatus').style.display='none';}
function carregarListaStatusFlags(){const c=document.getElementById('listaStatusFlags');if(!c)return;c.innerHTML=DB.statusFlags.map(f=>'<div class="flag-item"><span class="flag-color" style="background:'+f.cor+';"></span><span>'+f.nome+'</span><button onclick="removerStatusFlag('+f.id+')"><i class="fas fa-trash"></i></button></div>').join('');}
async function adicionarStatusFlag(){const n=document.getElementById('novoStatusNome').value.trim(),c=document.getElementById('novoStatusCor').value;if(!n)return alert('Digite um nome!');try{const resp=await fetchFromGS('adicionarStatusFlag',{nome:n,cor:c});if(resp&&resp.ok){DB.statusFlags.push({id:resp.id,nome:n,cor:c});salvarDB();carregarListaStatusFlags();document.getElementById('novoStatusNome').value='';}else alert('Erro');}catch(err){alert('Erro de comunicação.');}}
async function removerStatusFlag(id){try{const resp=await fetchFromGS('removerStatusFlag',{id});if(resp&&resp.ok){DB.statusFlags=DB.statusFlags.filter(f=>f.id!==id);salvarDB();carregarListaStatusFlags();}}catch(err){alert('Erro');}}

// ===== RECUPERAR VENDAS / BAIXAR PLANILHA =====
async function recuperarVendasDaPlanilha(){if(!confirm('Sobrescrever vendas locais?'))return;try{await sincronizarOperacionalDaNuvem(true);alert('✅ Recuperado!');carregarVendasAprovadas();}catch(e){alert('❌ Erro');}}
function toggleDropdown(){const d=document.getElementById('dropdownPlanilha');d.style.display=d.style.display==='none'?'block':'none';}
function abrirSelecaoMes(){document.getElementById('modalSelecionarMes').style.display='flex';}
function fecharSelecaoMes(){document.getElementById('modalSelecionarMes').style.display='none';}
async function baixarPlanilha(filtro){let v;if(filtro==='hoje')v=obterVendasAprovadasHoje();else if(filtro==='mes')v=obterVendasAprovadasMesAtual();else if(filtro==='geral')v=DB.ativacoes.filter(a=>a.status==='Aprovado'&&a.finalizada!==false);else{alert('Filtro inválido');return;}gerarExcel(v,'Vendas_'+filtro+'_'+hojeBR().replace(/\//g,'-'));}
async function confirmarSelecaoMes(){const i=document.getElementById('inputMesPlanilha').value;if(!i)return;const[ano,mes]=i.split('-').map(Number);const v=DB.ativacoes.filter(a=>a.status==='Aprovado'&&a.finalizada!==false).filter(a=>{const p=a.data.split('/');return p.length===3&&parseInt(p[2])===ano&&parseInt(p[1])===mes;});gerarExcel(v,'Vendas_'+i);fecharSelecaoMes();}
function gerarExcel(dados, nomeArquivo) {
    if (!dados || dados.length === 0) {
        alert('Nenhum dado para exportar.');
        return;
    }
    const dadosFormatados = dados.map(v => ({
        'Cliente': v.nomeCompleto || '',
        'CPF': v.cpf || '',
        'Plano': v.plano || v.produto || '',
        'Valor': v.valor || '0',
        'Vendedor': v.vendedorNome || '',
        'Status': v.status || '',
        'Data': v.data || '',
        'Instalação': v.instalacaoStatus || '',
        'Origem da Venda': v.origemVenda || ''
    }));
    const ws = XLSX.utils.json_to_sheet(dadosFormatados);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Vendas");
    XLSX.writeFile(wb, `${nomeArquivo}.xlsx`);
}

// ===== SINCRONIZAÇÃO MULTI-PC LEVE =====
// Em vez de baixar PENDENTES+VENDAS em todos os PCs a cada intervalo, cada PC
// consulta somente duas versões. Snapshot completo só acontece quando algo mudou.
let stageSyncTimer = null;

function stageAgendarSyncLeve(delayMs) {
    if (stageSyncTimer) clearTimeout(stageSyncTimer);
    const atraso = Number(delayMs) || (11000 + Math.floor(Math.random() * 7000));
    stageSyncTimer = setTimeout(async () => {
        stageSyncTimer = null;
        if (sessao && document.visibilityState === 'visible' && stageMutacoesAtivas === 0) {
            await stageProcessarOutboxVendas(true).catch(()=>{});
            await stageProcessarOutboxExclusoes().catch(()=>{});
            await stageSincronizarSeMudou(false).catch(()=>{});
            if (sessao && sessao.tipo === 'admin') renderizarDashboardLocal();
        }
        stageAgendarSyncLeve();
    }, atraso);
}

function stageExecutarPolling(force = false) {
    return stageSincronizarSeMudou(!!force);
}

document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && sessao) {
        stageSincronizarSeMudou(false).catch(()=>{});
    }
});

window.addEventListener('online', () => {
    console.log('✅ Conexão restabelecida. Sincronizando filas e servidor...');
    stageSetConnectionState('reconnecting', 'Conexão voltou. Sincronizando...');
    if (sessao) {
        Promise.allSettled([
            stageProcessarOutboxVendas(true),
            stageProcessarOutboxExclusoes()
        ]).finally(() => stageSincronizarSeMudou(true));
    } else testarConexaoStage();
});

window.addEventListener('offline', () => {
    stageSetConnectionState('offline');
    console.warn('⚠️ Navegador offline. Operações críticas permanecem na fila persistente até a conexão voltar.');
});

async function stageExecutarTarefasComLimite(tarefas, limite = 2) {
    const fila = tarefas.slice();
    const workers = Array.from({ length: Math.max(1, Math.min(limite, fila.length || 1)) }, async () => {
        while (fila.length) {
            const tarefa = fila.shift();
            try { await tarefa(); } catch (e) { console.warn('Sincronização auxiliar:', e); }
        }
    });
    await Promise.all(workers);
}

async function stageSincronizarConfiguracoes(incluirUsuarios = false) {
    const tarefas = [];
    if (incluirUsuarios) tarefas.push(() => sincronizarUsuariosDaNuvem(true));
    tarefas.push(
        () => sincronizarStatusFlagsDaNuvem(),
        () => sincronizarMetasVendas(),
        () => sincronizarProdutos(),
        () => sincronizarMetasProdutos(),
        () => sincronizarOpcoesVenda(),
        () => sincronizarMetasInstalacoes(),
        () => sincronizarPromocoes()
    );
    await stageExecutarTarefasComLimite(tarefas, 2);
}

// ===== LOGOUT =====
function logout(){stagePararTratandoHeartbeat();try{sessionStorage.removeItem('stage_session');sessionStorage.removeItem('stage_notificados_pendentes');}catch(e){}sessao=null;stageInvalidarCacheRede();document.getElementById('loginScreen').style.display='flex';document.getElementById('adminScreen').style.display='none';document.getElementById('vendedorScreen').style.display='none';}
function mostrarAdmin() {
    document.getElementById('loginScreen').style.display = 'none';
    document.getElementById('adminScreen').style.display = 'flex';
    document.getElementById('vendedorScreen').style.display = 'none';
    document.getElementById('userInfoAdmin').innerHTML = '<div style="font-weight:700;">' + sessao.nome + '</div><div style="font-size:11px;color:var(--primary-light);">👑 Administrador</div><div style="font-size:10px;color:rgba(255,255,255,0.4);">' + sessao.email + '</div>';

    // Mostra o último snapshot imediatamente; uma única chamada bootstrap reconcilia tudo.
    renderizarDashboardLocal();
    verificarPromocoesAdmin();
    (async () => {
        await stageFilaInicializar();
        stageProcessarOutboxVendas(true).catch(()=>{});
        stageProcessarOutboxExclusoes().catch(()=>{});
        await stageBootstrapServidor();
        renderizarDashboardLocal();
        stageAgendarSyncLeve(5000 + Math.floor(Math.random()*3000));
    })().catch(e => console.warn('Inicialização Admin:', e));
}

function mostrarVendedor() {
    document.getElementById('loginScreen').style.display = 'none';
    document.getElementById('adminScreen').style.display = 'none';
    document.getElementById('vendedorScreen').style.display = 'flex';
    document.getElementById('userInfoVendedor').innerHTML = '<div style="font-weight:700;">' + sessao.nome + '</div><div style="font-size:11px;color:var(--primary-light);">💼 Vendedor</div><div style="font-size:10px;color:rgba(255,255,255,0.4);">' + sessao.email + '</div>';

    mostrarSecaoVendedor(null, 'inicio');
    verificarNotificacoesVendedor();
    (async () => {
        await stageFilaInicializar();
        stageProcessarOutboxVendas(true).catch(()=>{});
        stageProcessarOutboxExclusoes().catch(()=>{});
        await stageBootstrapServidor();
        carregarInicioVendedor();
        renderBonusAtivoWidget();
        stageAgendarSyncLeve(5000 + Math.floor(Math.random()*3000));
    })().catch(e => console.warn('Inicialização Vendedor:', e));
}

// ===== FECHAR MODAIS COM ESC =====
document.addEventListener('keydown', function(e) {
    if (e.key === 'Escape' || e.keyCode === 27) {
        const modais = [
            { id: 'modalAtivacao', fechar: fecharModalAtivacao },
            { id: 'modalInfoAdicional', fechar: fecharModalInfoAdicional },
            { id: 'modalVisualizacao', fechar: fecharModalVisualizacao },
            { id: 'modalEditarUsuario', fechar: fecharModalEditar },
            { id: 'modalStatus', fechar: fecharModalStatus },
            { id: 'modalSelecionarMes', fechar: fecharSelecaoMes },
            { id: 'modalNovaVenda', fechar: fecharModalNovaVenda },
            { id: 'modalParabens', fechar: () => { document.getElementById('modalParabens').style.display = 'none'; } },
            { id: 'modalParabensVendedor', fechar: () => { document.getElementById('modalParabensVendedor').style.display = 'none'; } },
            { id: 'stage-bonus-modal-overlay', fechar: fecharModalBonusAtivo }
        ];
        for (let modal of modais) {
            const el = document.getElementById(modal.id);
            if (el && el.style.display === 'flex') {
                modal.fechar();
                e.preventDefault();
                break;
            }
        }
    }
});

// ===== TESTE =====
function preencherFormularioTeste() {
    document.getElementById('vNomeCompleto').value = 'Cliente Teste Automático';
    document.getElementById('vCpf').value = '123.456.789-00';
    document.getElementById('vDataNasc').value = '1990-01-01';
    document.getElementById('vOrgaoExpeditor').value = 'DETRAN';
    document.getElementById('vNomeMae').value = 'Maria da Silva Teste';
    document.getElementById('vRg').value = '12345678-9';
    document.getElementById('vDataExpedicao').value = '2010-01-01';
    document.getElementById('vEmail').value = 'teste@automacao.com.br';
    document.getElementById('vTelefone1').value = '(21) 99999-1111';
    document.getElementById('vTelefone2').value = '(21) 98888-2222';
    document.getElementById('vCep').value = '25011540';
    document.getElementById('vLogradouro').value = 'Rua São José';
    document.getElementById('vNumero').value = '123';
    document.getElementById('vComplemento').value = 'Sala 101';
    document.getElementById('vBairro').value = 'Parque Vila Nova';
    document.getElementById('vUf').value = 'RJ';
    document.getElementById('vCidade').value = 'Duque de Caxias';
    document.getElementById('vPontoReferencia').value = 'Próximo ao mercado';
    
    const setSelect = (id, val) => {
        const el = document.getElementById(id);
        if(el) {
            let opt = el.querySelector(`option[value="${val}"]`);
            if(opt) el.value = val;
            else if(el.options.length > 0) el.selectedIndex = 0;
        }
    };
    setSelect('vVelocidade', '600MB + TV BOX');
    setSelect('vPlano', '1 GIGA');
    setSelect('vFormaPagamento', 'BOLETO');
    setSelect('vOrigemVenda', 'MAILING PLANILHA');
    
    document.getElementById('vValor').value = '199.90';
    document.getElementById('vVencimento').value = '25';
    document.getElementById('vHp').value = 'ASDAS';
    document.getElementById('vViabilidade').value = 'GPON';
    document.getElementById('vPlanoTipo').value = 'MULTI';
    document.getElementById('vTipoAprovacao').value = 'APROVADO';

    const checkAtual = document.getElementById('checkDataAtual');
    const checkNova = document.getElementById('checkNovaData');
    const inputNovaData = document.getElementById('inputNovaData');
    if (checkAtual) { checkAtual.checked = true; }
    if (checkNova) { checkNova.checked = false; }
    if (inputNovaData) { inputNovaData.style.display = 'none'; inputNovaData.value = ''; }
    
    alert('Formulário preenchido automaticamente para teste!');
}

// ===== INICIALIZAÇÃO =====
document.addEventListener('DOMContentLoaded',()=>{
    ensureStageBadgeStyles();

    try {
        const lembrar = localStorage.getItem('stage_remember');
        if (lembrar) {
            const usuarioEl = document.getElementById('usuario');
            const lembrarEl = document.getElementById('lembrar');
            if (usuarioEl) usuarioEl.value = lembrar;
            if (lembrarEl) lembrarEl.checked = true;
        }
    } catch (e) {
        console.warn('Lembrete de usuário indisponível neste navegador:', e);
    }

    if (sessao) {
        sessao.tipo === 'admin' ? mostrarAdmin() : mostrarVendedor();
    }

    document.addEventListener('keydown', e => {
        const loginScreen = document.getElementById('loginScreen');
        if (e.key === 'Enter' && loginScreen && loginScreen.style.display !== 'none') {
            e.preventDefault();
            fazerLogin();
        }
    });

    verificarNotificacaoPendente();
    const busca = document.getElementById('buscaAtivacao');
    if (busca) busca.addEventListener('input', filtrarAtivacoes);

    console.log('STAGE CRM carregado:', STAGE_FRONTEND_VERSAO);
    stageFilaInicializar().then(()=>{
        if (sessao) { stageAgendarOutbox(1200); stageAgendarExclusoes(1800); }
    });
    if (!sessao) testarConexaoStage();
});
