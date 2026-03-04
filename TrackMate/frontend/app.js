// TrackMate Dashboard Application

class TrackMateApp {
    constructor() {
        this.map = null;
        this.markers = {};
        this.users = {};
        this.ws = null;
        this.selectedUserId = null;
        this.reconnectAttempts = 0;
        this.maxReconnectAttempts = 10;

        this.init();
    }

    init() {
        this.initMap();
        this.initWebSocket();
        this.initEventListeners();
    }

    // Initialize Leaflet Map
    initMap() {
        // Default to world view
        this.map = L.map('map', {
            center: [20, 0],
            zoom: 2,
            zoomControl: true
        });

        // Dark theme map tiles
        L.tileLayer('https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png', {
            attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors &copy; <a href="https://carto.com/attributions">CARTO</a>',
            maxZoom: 19
        }).addTo(this.map);
    }

    // Initialize WebSocket Connection
    initWebSocket() {
        const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
        const wsUrl = `${protocol}//${window.location.host}/ws/dashboard`;

        this.ws = new WebSocket(wsUrl);

        this.ws.onopen = () => {
            console.log('Dashboard WebSocket connected');
            this.updateConnectionStatus(true);
            this.reconnectAttempts = 0;
        };

        this.ws.onmessage = (event) => {
            const data = JSON.parse(event.data);
            this.handleMessage(data);
        };

        this.ws.onclose = () => {
            console.log('Dashboard WebSocket disconnected');
            this.updateConnectionStatus(false);
            this.attemptReconnect();
        };

        this.ws.onerror = (error) => {
            console.error('WebSocket error:', error);
        };
    }

    attemptReconnect() {
        if (this.reconnectAttempts < this.maxReconnectAttempts) {
            this.reconnectAttempts++;
            const delay = Math.min(1000 * Math.pow(2, this.reconnectAttempts), 30000);
            console.log(`Reconnecting in ${delay}ms... (attempt ${this.reconnectAttempts})`);
            setTimeout(() => this.initWebSocket(), delay);
        }
    }

    updateConnectionStatus(connected) {
        const dot = document.getElementById('connectionDot');
        const text = document.getElementById('connectionText');

        if (connected) {
            dot.classList.add('connected');
            text.textContent = 'Connected';
        } else {
            dot.classList.remove('connected');
            text.textContent = 'Disconnected';
        }
    }

    // Handle WebSocket Messages
    handleMessage(data) {
        console.log('Received:', data);

        switch (data.type) {
            case 'init':
                this.handleInit(data.users);
                break;
            case 'location_update':
                this.handleLocationUpdate(data);
                break;
            case 'user_online':
                this.handleUserOnline(data);
                break;
            case 'user_offline':
                this.handleUserOffline(data);
                break;
            case 'user_renamed':
                this.handleUserRenamed(data);
                break;
            case 'user_updated':
                this.handleUserUpdated(data);
                break;
        }
    }

    handleInit(users) {
        users.forEach(user => {
            this.users[user.id] = user;
            if (user.latitude && user.longitude) {
                this.updateMarker(user.id, user.name, user.latitude, user.longitude, user.is_online);
            }
        });
        this.renderUserList();
        this.updateActiveCount();
    }

    handleLocationUpdate(data) {
        const { user_id, name, email, phone, latitude, longitude, speed, activity_type, timestamp } = data;

        // Update user data
        if (!this.users[user_id]) {
            this.users[user_id] = { id: user_id, name, is_online: true };
        }

        const user = this.users[user_id];
        user.name = name;
        if (email) user.email = email;
        if (phone) user.phone = phone;
        user.latitude = latitude;
        user.longitude = longitude;
        user.speed = speed;
        user.activity_type = activity_type;
        user.last_update = timestamp;
        user.is_online = true;

        // Update marker
        this.updateMarker(user_id, name, latitude, longitude, true);

        // Update UI
        this.renderUserList();
    }

    handleUserOnline(data) {
        const { user_id, name, email, phone } = data;

        if (!this.users[user_id]) {
            this.users[user_id] = { id: user_id, name, is_online: true };
        } else {
            this.users[user_id].is_online = true;
        }

        if (email) this.users[user_id].email = email;
        if (phone) this.users[user_id].phone = phone;

        this.renderUserList();
        this.updateActiveCount();
        this.showToast(`🟢 ${name} is now online`, 'success');
    }

    handleUserUpdated(data) {
        const { user_id, name, email, phone } = data;

        if (this.users[user_id]) {
            this.users[user_id].name = name;
            this.users[user_id].email = email;
            this.users[user_id].phone = phone;

            this.renderUserList();

            // Update marker popup
            if (this.markers[user_id]) {
                const user = this.users[user_id]; // updateMarker might need full user obj if I change it, but popup content generation uses this.users
                this.markers[user_id].setPopupContent(this.createPopupContent(user_id, name));
            }
        }
    }

    handleUserOffline(data) {
        const { user_id } = data;

        if (this.users[user_id]) {
            this.users[user_id].is_online = false;
            this.renderUserList();
            this.updateActiveCount();
            this.showToast(`⚫ ${this.users[user_id].name} went offline`, 'warning');
        }
    }

    handleUserRenamed(data) {
        // Legacy support or alias to updated
        this.handleUserUpdated(data);
    }

    // Map Markers
    updateMarker(userId, name, lat, lng, isOnline) {
        const user = this.users[userId];
        const activityIcon = this.getActivityIcon(user.activity_type);

        const icon = L.divIcon({
            className: 'custom-marker-container',
            html: `
                <div style="
                    width: 30px;
                    height: 30px;
                    background: ${isOnline ? 'linear-gradient(135deg, #6366f1, #8b5cf6)' : '#71717a'};
                    border-radius: 50%;
                    border: 3px solid white;
                    box-shadow: 0 0 20px ${isOnline ? 'rgba(99, 102, 241, 0.5)' : 'rgba(0,0,0,0.3)'};
                    display: flex;
                    align-items: center;
                    justify-content: center;
                    font-size: 16px;
                ">${activityIcon}</div>
            `,
            iconSize: [30, 30],
            iconAnchor: [15, 15]
        });

        if (this.markers[userId]) {
            this.markers[userId].setLatLng([lat, lng]);
            this.markers[userId].setIcon(icon);
            this.markers[userId].setPopupContent(this.createPopupContent(userId, name));
        } else {
            this.markers[userId] = L.marker([lat, lng], { icon })
                .addTo(this.map)
                .bindPopup(this.createPopupContent(userId, name));
        }

        // If this is the selected user, fly to their location
        if (this.selectedUserId === userId) {
            this.map.flyTo([lat, lng], 15, { duration: 1 });
        }
    }

    createPopupContent(userId, name) {
        const user = this.users[userId];
        const activity = user.activity_type ? user.activity_type.replace('_', ' ').toUpperCase() : 'UNKNOWN';
        const speed = user.speed ? (user.speed * 3.6).toFixed(1) + ' km/h' : '0 km/h';

        return `
            <div style="min-width: 150px">
                <strong>${name}</strong><br>
                ${user.email ? `<small>📧 ${user.email}</small><br>` : ''}
                ${user.phone ? `<small>📱 ${user.phone}</small><br>` : ''}
                <hr style="margin: 5px 0; border: 0; border-top: 1px solid #ccc;">
                Status: <strong>${activity}</strong> (${speed})<br>
                <small>Last update: ${user?.last_update ? new Date(user.last_update).toLocaleTimeString() : 'N/A'}</small>
            </div>
        `;
    }

    getActivityIcon(type) {
        switch (type) {
            case 'in_vehicle': return '🚗';
            case 'walking': return '🚶';
            case 'stationary': return '🛑';
            default: return '📍';
        }
    }

    // Render User List
    renderUserList() {
        const container = document.getElementById('userList');
        const emptyState = document.getElementById('emptyState');
        const userIds = Object.keys(this.users);

        if (userIds.length === 0) {
            emptyState.style.display = 'flex';
            return;
        }

        emptyState.style.display = 'none';

        // Sort: online first, then by name
        userIds.sort((a, b) => {
            const userA = this.users[a];
            const userB = this.users[b];
            if (userA.is_online !== userB.is_online) {
                return userA.is_online ? -1 : 1;
            }
            return userA.name.localeCompare(userB.name);
        });

        container.innerHTML = userIds.map(id => {
            const user = this.users[id];
            const isSelected = id === this.selectedUserId;
            const trackUrl = `${window.location.origin}/track/${id}`;
            const activityIcon = this.getActivityIcon(user.activity_type);

            return `
                <div class="user-card ${isSelected ? 'active' : ''}" data-user-id="${id}">
                    <div class="user-header">
                        <span class="user-name">
                            <span class="online-indicator ${user.is_online ? 'online' : ''}"></span>
                            ${this.escapeHtml(user.name)}
                        </span>
                        <button class="copy-link-btn" data-url="${trackUrl}" onclick="event.stopPropagation(); app.copyTrackingLink('${trackUrl}')">
                            📋
                        </button>
                    </div>
                    
                    ${user.email || user.phone ? `
                        <div style="font-size: 0.75rem; color: #aaa; margin-bottom: 4px;">
                            ${user.email ? `<div>📧 ${this.escapeHtml(user.email)}</div>` : ''}
                            ${user.phone ? `<div>📱 ${this.escapeHtml(user.phone)}</div>` : ''}
                        </div>
                    ` : ''}
                    
                    ${user.latitude ? `
                        <div class="user-location">
                            ${activityIcon} ${user.latitude.toFixed(4)}, ${user.longitude.toFixed(4)}
                        </div>
                    ` : ''}
                    <div class="user-meta">
                        ${user.last_update ? `Last seen: ${new Date(user.last_update).toLocaleTimeString()}` : 'No location data yet'}
                    </div>
                </div>
            `;
        }).join('');

        // Add click handlers
        container.querySelectorAll('.user-card').forEach(card => {
            card.addEventListener('click', () => {
                const userId = card.dataset.userId;
                this.selectUser(userId);
            });
        });
    }

    selectUser(userId) {
        this.selectedUserId = userId;
        this.renderUserList();

        const user = this.users[userId];
        if (user?.latitude && user?.longitude) {
            this.map.flyTo([user.latitude, user.longitude], 15, { duration: 1 });
            this.markers[userId]?.openPopup();
        }
    }

    updateActiveCount() {
        const count = Object.values(this.users).filter(u => u.is_online).length;
        document.getElementById('activeCount').textContent = count;
    }

    // Event Listeners
    initEventListeners() {
        // Add user form
        document.getElementById('addUserForm').addEventListener('submit', async (e) => {
            e.preventDefault();
            const nameInput = document.getElementById('newUserName');
            const name = nameInput.value.trim();

            if (name) {
                await this.createUser(name);
                nameInput.value = '';
            }
        });
    }

    // API Calls
    async createUser(name) {
        try {
            const response = await fetch(`/api/users?name=${encodeURIComponent(name)}`, {
                method: 'POST'
            });
            const data = await response.json();

            // Add to local state
            this.users[data.id] = {
                id: data.id,
                name: data.name,
                is_online: false
            };

            this.renderUserList();
            this.showToast(`✅ User "${name}" created! Copy their tracking link.`, 'success');

            // Copy link to clipboard
            const trackUrl = `${window.location.origin}/track/${data.id}`;
            this.copyTrackingLink(trackUrl);

        } catch (error) {
            console.error('Error creating user:', error);
            this.showToast('❌ Failed to create user', 'error');
        }
    }

    copyTrackingLink(url) {
        navigator.clipboard.writeText(url).then(() => {
            this.showToast('📋 Tracking link copied to clipboard!', 'success');
        }).catch(() => {
            this.showToast('Failed to copy link', 'error');
        });
    }

    // Utilities
    escapeHtml(text) {
        const div = document.createElement('div');
        div.textContent = text;
        return div.innerHTML;
    }

    showToast(message, type = 'info') {
        const container = document.getElementById('toastContainer');
        const toast = document.createElement('div');
        toast.className = `toast ${type}`;
        toast.textContent = message;

        container.appendChild(toast);

        setTimeout(() => {
            toast.style.opacity = '0';
            toast.style.transform = 'translateX(100px)';
            setTimeout(() => toast.remove(), 300);
        }, 3000);
    }
}

// Initialize app
const app = new TrackMateApp();
