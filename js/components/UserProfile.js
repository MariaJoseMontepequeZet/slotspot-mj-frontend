import { translations, getLang, setLang } from '../i18n.js';
import { esDemo } from '../modo.js';
import { store } from '../store.js';
import { escapeHTML } from '../utils.js';

export class UserProfile extends HTMLElement {
    constructor() {
        super();
        this.attachShadow({ mode: 'open' });
    }

    connectedCallback() {
        this.render();
    }

    showMsg(id, msg, isError = false) {
        const el = this.shadowRoot.getElementById(id);
        if (el) {
            el.textContent = msg;
            el.className = isError ? 'msg msg-error' : 'msg msg-success';
            el.style.display = 'block';
            setTimeout(() => {
                el.style.display = 'none';
            }, 3000);
        }
    }

    render() {
        const t = translations[getLang()] || translations['es'];
        const user = store.getUser();

        this.shadowRoot.innerHTML = `
            <link rel="stylesheet" href="css/profile.css">
            <div class="profile-overlay" id="profileOverlay">
                <div class="profile-modal">
                    <button class="close-btn" id="closeBtn" aria-label="${t.profile_close}">&times;</button>
                    
                    <!-- Header del perfil -->
                    <div class="profile-header">
                        <div class="profile-avatar-big"></div>
                        <h2 id="displayName">${escapeHTML(user.nombre || t.profile_default_name)}</h2>
                        <p class="profile-email" id="displayEmail">${escapeHTML(user.email || '')}</p>
                    </div>

                    <div id="profileMsg" class="msg" style="display:none;"></div>

                    <!-- Formulario de edición -->
                    <div class="settings-section">
                        <h3>${t.profile_personal_data}</h3>
                        
                        <label>${t.profile_name}</label>
                        <input type="text" id="inputName" value="${escapeHTML(user.nombre)}" placeholder="${t.profile_placeholder_name}" disabled>
                        
                        <label>${t.profile_email}</label>
                        <input type="email" id="inputEmail" value="${escapeHTML(user.email)}" placeholder="${t.profile_placeholder_email}" disabled>
                        <p class="hint">${t.profile_managed_by_admin}</p>
                    </div>

                    <div class="settings-section">
                        <h3>${t.profile_change_password}</h3>
                        
                        <label>${t.profile_current_password}</label>
                        <input type="password" id="inputCurrentPass" placeholder="${t.profile_placeholder_current_password}">
                        
                        <label>${t.profile_new_password}</label>
                        <input type="password" id="inputNewPass" placeholder="${t.profile_placeholder_new_password}">
                    </div>

                    <div class="settings-section">
                        <h3>${t.profile_lang}</h3>
                        <select id="langSelect">
                            <option value="es" ${getLang() === 'es' ? 'selected' : ''}>${t.profile_language_option_es}</option>
                            <option value="en" ${getLang() === 'en' ? 'selected' : ''}>${t.profile_language_option_en}</option>
                        </select>
                    </div>

                    <button id="saveBtn" class="save-btn">${t.profile_save}</button>
                    <button id="logoutBtn" class="logout-btn">${t.profile_logout}</button>
                </div>
            </div>
        `;

        const displayName = user.nombre || t.profile_default_name;
        this.shadowRoot.querySelector('.profile-avatar-big').textContent = displayName
            .charAt(0)
            .toUpperCase();

        this.setupEvents();
    }

    setupEvents() {
        const t = translations[getLang()] || translations['es'];

        // Cerrar modal
        this.shadowRoot.getElementById('closeBtn').onclick = () => {
            window.dispatchEvent(new CustomEvent('show-dashboard'));
        };

        // Clic fuera del modal para cerrar
        this.shadowRoot.getElementById('profileOverlay').onclick = (e) => {
            if (e.target.id === 'profileOverlay') {
                window.dispatchEvent(new CustomEvent('show-dashboard'));
            }
        };

        // Guardar cambios: contraseña en el servidor e idioma en este navegador
        const saveBtn = this.shadowRoot.getElementById('saveBtn');
        saveBtn.onclick = async () => {
            if (esDemo()) return this.showMsg('profileMsg', t.profile_demo_blocked, true);

            const currentPassInput = this.shadowRoot.getElementById('inputCurrentPass');
            const newPassInput = this.shadowRoot.getElementById('inputNewPass');
            const currentPass = currentPassInput.value;
            const newPass = newPassInput.value;
            const newLang = this.shadowRoot.getElementById('langSelect').value;

            if (currentPass || newPass) {
                if (!currentPass)
                    return this.showMsg('profileMsg', t.profile_enter_current_password, true);
                if (!newPass) return this.showMsg('profileMsg', t.profile_enter_new_password, true);
                if (newPass.length < 8)
                    return this.showMsg('profileMsg', t.profile_invalid_new_password, true);

                saveBtn.disabled = true;
                try {
                    await store.cambiarPassword(currentPass, newPass);
                } catch (error) {
                    saveBtn.disabled = false;
                    const mensaje =
                        error?.codigo === 'credenciales_invalidas'
                            ? t.profile_invalid_current_password
                            : error?.message || t.api_error_generic;
                    return this.showMsg('profileMsg', mensaje, true);
                }
                saveBtn.disabled = false;
                currentPassInput.value = '';
                newPassInput.value = '';
            }

            this.showMsg('profileMsg', t.profile_saved_success);

            // Cambiar idioma si cambió
            if (newLang !== getLang()) {
                setTimeout(() => setLang(newLang), 1000);
            }
        };

        // Logout
        this.shadowRoot.getElementById('logoutBtn').onclick = () => {
            window.dispatchEvent(new CustomEvent('logout'));
        };
    }
}

if (!customElements.get('user-profile')) {
    customElements.define('user-profile', UserProfile);
}
