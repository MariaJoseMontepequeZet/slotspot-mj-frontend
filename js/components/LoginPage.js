import { almacen, sesion } from '../almacen.js';
import { translations, getLang } from '../i18n.js';
import { api } from '../api.js';
import { store } from '../store.js';
import { escapeHTML } from '../utils.js';

export class LoginPage extends HTMLElement {
    constructor() {
        super();
        this.attachShadow({ mode: 'open' });
    }

    connectedCallback() {
        this.render();
    }

    render() {
        const t = translations[getLang()] || translations['es'];
        const savedEmail = almacen.getItem('cp_saved_email') || '';
        almacen.removeItem('cp_saved_pass');
        const rememberChecked = savedEmail ? 'checked' : '';

        this.shadowRoot.innerHTML = `
            <link rel="stylesheet" href="css/login.css">
            <div class="login-overlay">
                <div class="login-card">
                    <div class="login-header">
                        <div class="login-logo">P</div>
                        <h1>SLOTSPOT<span>MJ</span></h1>
                        <p class="login-subtitle">${t.login_subtitle}</p>
                    </div>

                    <div id="errorMsg" class="login-error" style="display:none;"></div>

                    <form id="loginForm">
                        <label>${t.login_email}</label>
                        <input type="email" id="email" placeholder="${t.login_placeholder_email}" 
                               value="${escapeHTML(savedEmail)}" autocomplete="email" required>

                        <label>${t.login_password}</label>
                        <div class="password-group">
                            <input type="password" id="password" placeholder="${t.login_placeholder_password}" 
                                   autocomplete="current-password" required>
                            <button type="button" id="togglePass" class="toggle-pass">${t.login_password_show}</button>
                        </div>

                        <div class="remember-row">
                            <label class="checkbox-label">
                                <input type="checkbox" id="remember" ${rememberChecked}>
                                <span>${t.login_remember}</span>
                            </label>
                        </div>

                        <button type="submit" id="loginBtn" class="login-btn">${t.login_button}</button>
                    </form>

                    <button type="button" id="demoBtn" class="demo-btn">${t.login_demo_button}</button>
                </div>
            </div>
        `;

        this.setupEvents(t);
    }

    setupEvents(t) {
        const form = this.shadowRoot.getElementById('loginForm');
        const emailInput = this.shadowRoot.getElementById('email');
        const passInput = this.shadowRoot.getElementById('password');
        const rememberCheck = this.shadowRoot.getElementById('remember');
        const toggleBtn = this.shadowRoot.getElementById('togglePass');

        this.shadowRoot.getElementById('demoBtn').onclick = () => {
            window.dispatchEvent(new CustomEvent('demo-login'));
        };

        toggleBtn.onclick = () => {
            if (passInput.type === 'password') {
                passInput.type = 'text';
                toggleBtn.textContent = t.login_password_hide;
            } else {
                passInput.type = 'password';
                toggleBtn.textContent = t.login_password_show;
            }
        };

        form.onsubmit = async (e) => {
            e.preventDefault();

            const email = emailInput.value.trim();
            const password = passInput.value;

            if (!email) return this.showError(t.login_error_no_email);
            if (!password) return this.showError(t.login_error_no_password);

            const loginBtn = this.shadowRoot.getElementById('loginBtn');
            loginBtn.disabled = true;
            try {
                await api.login(email, password);
                await store.cargar();
            } catch (error) {
                store.cerrarSesion();
                loginBtn.disabled = false;
                const mensaje =
                    error?.codigo === 'credenciales_invalidas'
                        ? t.login_error_credentials
                        : error?.message || t.api_error_generic;
                this.showError(mensaje);
                passInput.value = '';
                passInput.focus();
                return;
            }

            if (rememberCheck.checked) {
                almacen.setItem('cp_saved_email', email);
            } else {
                almacen.removeItem('cp_saved_email');
            }

            sesion.setItem('cp_logged_in', 'true');
            window.dispatchEvent(new CustomEvent('login-success'));
        };
    }

    showError(msg) {
        const errorMsg = this.shadowRoot.getElementById('errorMsg');
        errorMsg.textContent = msg;
        errorMsg.style.display = 'block';
        errorMsg.style.animation = 'none';
        errorMsg.offsetHeight;
        errorMsg.style.animation = 'shakeLogin 0.4s ease';
        setTimeout(() => {
            errorMsg.style.display = 'none';
        }, 5000);
    }
}

if (!customElements.get('login-page')) {
    customElements.define('login-page', LoginPage);
}
