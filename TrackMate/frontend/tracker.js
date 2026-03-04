// TrackMate - Mobile Location Tracker

class LocationTracker {
    constructor() {
        this.ws = null;
        this.isTracking = false;
        this.watchId = null;
        this.updateCount = 0;
        this.userId = this.getUserId();

        this.init();
    }

    init() {
        this.log('Initializing LocationTracker...');
        // Set default name from userId
        const nameInput = document.getElementById('userName');
        if (nameInput) {
            nameInput.value = `User-${this.userId.substring(0, 8)}`;
        } else {
            this.log('Error: userName input not found');
        }

        // Check if geolocation is supported
        if (!navigator.geolocation) {
            this.showError('Geolocation is not supported by your browser');
            this.log('Error: Geolocation not supported');
            document.getElementById('trackBtn').disabled = true;
        } else {
            this.log('Geolocation is supported');
        }
    }

    log(msg) {
        console.log(msg);
        const debugEl = document.getElementById('debugLog');
        if (debugEl) {
            const line = document.createElement('div');
            line.textContent = `${new Date().toLocaleTimeString()} - ${msg}`;
            debugEl.appendChild(line);
            debugEl.scrollTop = debugEl.scrollHeight;
        }
    }

    getUserId() {
        // ... existing code ...
        // Check if user ID is in URL
        const pathParts = window.location.pathname.split('/');
        const urlUserId = pathParts[pathParts.length - 1];

        if (urlUserId && urlUserId !== 'track.html') {
            return urlUserId;
        }

        // Check localStorage
        let userId = localStorage.getItem('trackmate_user_id');
        if (!userId) {
            userId = this.generateUUID();
            localStorage.setItem('trackmate_user_id', userId);
        }
        return userId;
    }

    generateUUID() {
        return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function (c) {
            const r = Math.random() * 16 | 0;
            const v = c === 'x' ? r : (r & 0x3 | 0x8);
            return v.toString(16);
        });
    }

    connectWebSocket() {
        return new Promise((resolve, reject) => {
            const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
            const wsUrl = `${protocol}//${window.location.host}/ws/track/${this.userId}`;

            this.log(`Connecting to WS: ${wsUrl}`);

            this.ws = new WebSocket(wsUrl);

            this.ws.onopen = () => {
                this.log('WebSocket connected');

                // Send user identity
                this.sendIdentity();

                resolve();
            };

            this.ws.onclose = (event) => {
                this.log(`WebSocket disconnected (Code: ${event.code})`);
                if (this.isTracking) {
                    this.log('Attempting reconnect in 3s...');
                    // Attempt to reconnect
                    setTimeout(() => {
                        if (this.isTracking) {
                            this.connectWebSocket();
                        }
                    }, 3000);
                }
            };

            this.ws.onerror = (error) => {
                this.log('WebSocket error occurred');
                console.error('WebSocket error:', error);
                reject(error);
            };
        });
    }

    sendIdentity() {
        if (this.ws && this.ws.readyState === WebSocket.OPEN) {
            const name = document.getElementById('userName').value.trim();
            const email = document.getElementById('userEmail') ? document.getElementById('userEmail').value.trim() : '';
            const phone = document.getElementById('userPhone') ? document.getElementById('userPhone').value.trim() : '';

            this.ws.send(JSON.stringify({
                type: 'set_identity',
                name: name,
                email: email,
                phone: phone
            }));
        }
    }

    async startTracking() {
        this.log('startTracking called');
        try {
            this.updateUI('connecting');
            this.log('UI updated to connecting');

            // Connect WebSocket first
            await this.connectWebSocket();
            this.log('WebSocket connection successful');

            this.updateUI('requesting');
            this.log('Requesting geolocation...');

            // Start watching position
            this.watchId = navigator.geolocation.watchPosition(
                (position) => this.handlePosition(position),
                (error) => this.handleError(error),
                {
                    enableHighAccuracy: true,
                    timeout: 10000,
                    maximumAge: 0
                }
            );
            this.log(`WatchPosition started. ID: ${this.watchId}`);

            this.isTracking = true;
            this.updateUI('tracking');

        } catch (error) {
            this.log(`Start tracking failed: ${error}`);
            this.showError('Failed to connect to server. Please try again.');
            this.updateUI('ready');
        }
    }

    stopTracking() {
        this.log('stopTracking called');
        this.isTracking = false;

        if (this.watchId !== null) {
            navigator.geolocation.clearWatch(this.watchId);
            this.watchId = null;
            this.log('Geolocation watch cleared');
        }

        if (this.ws) {
            this.ws.close();
            this.ws = null;
            this.log('WebSocket closed');
        }

        this.updateUI('stopped');
    }

    handlePosition(position) {
        const { latitude, longitude, accuracy, speed } = position.coords;

        let currentSpeed = speed;
        // If speed is null, we could calculate it, but for now let's default to 0 if null
        if (currentSpeed === null) currentSpeed = 0;

        // Determine activity
        let activity = 'stationary';
        if (currentSpeed > 0.5 && currentSpeed < 5) {
            activity = 'walking';
        } else if (currentSpeed >= 5) {
            activity = 'in_vehicle';
        }

        // Update UI
        document.getElementById('latValue').textContent = latitude.toFixed(6);
        document.getElementById('lngValue').textContent = longitude.toFixed(6);
        document.getElementById('accValue').textContent = `±${accuracy.toFixed(1)}m`;
        document.getElementById('locationInfo').style.display = 'block';

        // Send to server
        if (this.ws && this.ws.readyState === WebSocket.OPEN) {
            this.ws.send(JSON.stringify({
                type: 'location',
                latitude: latitude,
                longitude: longitude,
                accuracy: accuracy,
                speed: currentSpeed,
                activity_type: activity
            }));

            this.updateCount++;
            document.getElementById('updateCount').textContent = this.updateCount;
        } else {
            this.log('WS not open, cannot send location');
        }
    }

    handleError(error) {
        let message = '';
        this.log(`Geolocation error: ${error.code} - ${error.message}`);

        switch (error.code) {
            case error.PERMISSION_DENIED:
                message = 'Location permission denied. Please allow location access in your browser settings.';
                break;
            case error.POSITION_UNAVAILABLE:
                message = 'Location information unavailable. Make sure GPS is enabled.';
                break;
            case error.TIMEOUT:
                message = 'Location request timed out. Trying again...';
                // Don't stop tracking on timeout, it will retry
                return;
            default:
                message = 'An unknown error occurred getting your location.';
        }

        this.showError(message);
        this.stopTracking();
    }

    showError(message) {
        const errorEl = document.getElementById('errorMessage');
        errorEl.textContent = message;
        errorEl.style.display = 'block';
    }

    hideError() {
        document.getElementById('errorMessage').style.display = 'none';
    }

    updateUI(state) {
        const statusIcon = document.getElementById('statusIcon');
        const statusText = document.getElementById('statusText');
        const statusSubtitle = document.getElementById('statusSubtitle');
        const trackBtn = document.getElementById('trackBtn');
        const btnIcon = document.getElementById('btnIcon');
        const btnText = document.getElementById('btnText');

        this.hideError();

        switch (state) {
            case 'connecting':
                statusIcon.textContent = '🔄';
                statusIcon.classList.remove('tracking');
                statusText.textContent = 'Connecting...';
                statusSubtitle.textContent = 'Establishing connection to server';
                trackBtn.disabled = true;
                break;

            case 'requesting':
                statusIcon.textContent = '📍';
                statusIcon.classList.remove('tracking');
                statusText.textContent = 'Requesting Location...';
                statusSubtitle.textContent = 'Please allow location access when prompted';
                trackBtn.disabled = true;
                break;

            case 'tracking':
                statusIcon.textContent = '📡';
                statusIcon.classList.add('tracking');
                statusText.textContent = 'Tracking Active';
                statusSubtitle.textContent = 'Your location is being shared';
                trackBtn.className = 'btn btn-stop';
                btnIcon.textContent = '⏹️';
                btnText.textContent = 'Stop Tracking';
                trackBtn.disabled = false;
                break;

            case 'stopped':
                statusIcon.textContent = '✓';
                statusIcon.classList.remove('tracking');
                statusText.textContent = 'Tracking Stopped';
                statusSubtitle.textContent = 'Your location is no longer being shared';
                trackBtn.className = 'btn btn-start';
                btnIcon.textContent = '▶️';
                btnText.textContent = 'Start Tracking';
                trackBtn.disabled = false;
                break;

            case 'ready':
            default:
                statusIcon.textContent = '📡';
                statusIcon.classList.remove('tracking');
                statusText.textContent = 'Ready to Track';
                statusSubtitle.textContent = 'Tap the button below to start sharing your location';
                trackBtn.className = 'btn btn-start';
                btnIcon.textContent = '▶️';
                btnText.textContent = 'Start Tracking';
                trackBtn.disabled = false;
                break;
        }
    }
}

// Initialize when DOM is ready
document.addEventListener('DOMContentLoaded', () => {
    // Create tracker instance
    const tracker = new LocationTracker();
    window.tracker = tracker; // For debugging access

    // Attach button listener
    const trackBtn = document.getElementById('trackBtn');
    if (trackBtn) {
        trackBtn.addEventListener('click', () => {
            console.log('Track button clicked');
            if (tracker.isTracking) {
                tracker.stopTracking();
            } else {
                tracker.startTracking();
            }
        });
    } else {
        console.error('TrackMate: Track button not found');
    }

    // Update identity when changed
    ['userName', 'userEmail', 'userPhone'].forEach(id => {
        const el = document.getElementById(id);
        if (el) {
            el.addEventListener('change', () => {
                if (tracker.ws && tracker.ws.readyState === WebSocket.OPEN) {
                    tracker.sendIdentity();
                }
            });
        }
    });
});
