/**
 * Main application entry point
 * Handles UI interactions and Bluetooth service integration
 */

import { BluetoothService, BluetoothMessage, DeviceInfo } from './bluetooth-service.js';

class BluetoothWebInterface {
    private bluetoothService: BluetoothService;
    private messageLog!: HTMLElement;
    private messageInput!: HTMLInputElement;
    private connectionStatus!: HTMLElement;
    private deviceInfo!: HTMLElement;

    // UI Elements
    private scanBtn!: HTMLButtonElement;
    private disconnectBtn!: HTMLButtonElement;
    private sendBtn!: HTMLButtonElement;
    private clearLogBtn!: HTMLButtonElement;
    private saveLogBtn!: HTMLButtonElement;
    private quickActionBtns!: NodeListOf<HTMLButtonElement>;
    private encodingSelect!: HTMLSelectElement;
    private autoscrollCheckbox!: HTMLInputElement;

    // Device info elements
    private deviceNameEl!: HTMLElement;
    private deviceIdEl!: HTMLElement;
    private gattStatusEl!: HTMLElement;
    private servicesCountEl!: HTMLElement;
    private signalStrengthEl!: HTMLElement;
    private mtuEl!: HTMLElement;
    private maxMessageLengthEl!: HTMLElement;

    constructor() {
        this.initializeElements();
        this.bluetoothService = new BluetoothService();
        this.bluetoothService.setEncoding(this.encodingSelect.value as 'utf-8' | 'ascii');
        this.setupEventListeners();
        this.setupBluetoothListeners();
        this.updateUI();
    }

    /**
     * Initialize DOM elements
     */
    private initializeElements(): void {
        // Main UI elements
        this.messageLog = document.getElementById('messageLog')!;
        this.messageInput = document.getElementById('messageInput') as HTMLInputElement;
        this.connectionStatus = document.getElementById('connectionStatus')!;
        this.deviceInfo = document.getElementById('deviceInfo')!;

        // Buttons
        this.scanBtn = document.getElementById('scanBtn') as HTMLButtonElement;
        this.disconnectBtn = document.getElementById('disconnectBtn') as HTMLButtonElement;
        this.sendBtn = document.getElementById('sendBtn') as HTMLButtonElement;
        this.clearLogBtn = document.getElementById('clearLogBtn') as HTMLButtonElement;
        this.saveLogBtn = document.getElementById('saveLogBtn') as HTMLButtonElement;
        this.quickActionBtns = document.querySelectorAll('[data-message]') as NodeListOf<HTMLButtonElement>;
        this.encodingSelect = document.getElementById('encodingSelect') as HTMLSelectElement;
        this.autoscrollCheckbox = document.getElementById('autoscrollCheckbox') as HTMLInputElement;

        // Device info elements
        this.deviceNameEl = document.getElementById('deviceName')!;
        this.deviceIdEl = document.getElementById('deviceId')!;
        this.gattStatusEl = document.getElementById('gattStatus')!;
        this.servicesCountEl = document.getElementById('servicesCount')!;
        this.signalStrengthEl = document.getElementById('signalStrength')!;
        this.mtuEl = document.getElementById('mtu')!;
        this.maxMessageLengthEl = document.getElementById('maxMessageLength')!;
    }

    /**
     * Set up UI event listeners
     */
    private setupEventListeners(): void {
        // Connection buttons
        this.scanBtn.addEventListener('click', () => this.handleScan());
        this.disconnectBtn.addEventListener('click', () => this.handleDisconnect());

        // Messaging
        this.sendBtn.addEventListener('click', () => this.handleSendMessage());
        this.messageInput.addEventListener('keypress', (e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                this.handleSendMessage();
            }
        });

        // Quick action buttons
        this.quickActionBtns.forEach(btn => {
            btn.addEventListener('click', () => {
                const message = btn.dataset.message;
                if (message) {
                    this.sendQuickMessage(message);
                }
            });
        });

        // Clear log
        this.clearLogBtn.addEventListener('click', () => {
            this.clearMessageLog(true);
            this.addSystemMessage('Message log cleared');
        });

        // Save log
        this.saveLogBtn.addEventListener('click', () => this.saveLogToFile());

        // Encoding selector
        this.encodingSelect.addEventListener('change', () => {
            const encoding = this.encodingSelect.value as 'utf-8' | 'ascii';
            this.bluetoothService.setEncoding(encoding);
        });

        // Autoscroll checkbox
        this.autoscrollCheckbox.addEventListener('change', () => {
            // If autoscroll is re-enabled and user is near bottom, scroll to bottom
            if (this.autoscrollCheckbox.checked) {
                this.scrollToBottom();
            }
        });

        // Check for Bluetooth availability on page load
        this.checkBluetoothAvailability();
    }

    /**
     * Set up Bluetooth service listeners
     */
    private setupBluetoothListeners(): void {
        this.bluetoothService.onMessage((message: BluetoothMessage) => {
            this.addMessageToLog(message);
        });

        this.bluetoothService.onStatusUpdate((info: DeviceInfo | null) => {
            this.updateDeviceInfo(info);
            this.updateUI();
        });
    }

    /**
     * Check if Bluetooth is available
     */
    private async checkBluetoothAvailability(): Promise<void> {
        try {
            const available = await navigator.bluetooth.getAvailability();
            if (!available) {
                this.addSystemMessage('Bluetooth is not available on this device');
                this.scanBtn.disabled = true;
            }

            // Listen for availability changes
            navigator.bluetooth.addEventListener('availabilitychanged', (event: any) => {
                if (event.value) {
                    this.addSystemMessage('Bluetooth is now available');
                    this.scanBtn.disabled = false;
                } else {
                    this.addSystemMessage('Bluetooth is no longer available');
                    this.scanBtn.disabled = true;
                }
            });
        } catch (error) {
            console.warn('Bluetooth availability check failed:', error);
        }
    }

    /**
     * Handle device scanning and connection
     */
    private async handleScan(): Promise<void> {
        try {
            // Clear the output when starting a new connection
            this.clearMessageLog();
            
            this.scanBtn.disabled = true;
            this.scanBtn.innerHTML = '<span class="btn-icon">⏳</span> Scanning...';
            this.updateConnectionStatus('connecting');

            await this.bluetoothService.scanAndConnect();
            
        } catch (error) {
            console.error('Scan failed:', error);
            this.addErrorMessage(`Scan failed: ${error instanceof Error ? error.message : 'Unknown error'}`);
        } finally {
            this.scanBtn.disabled = false;
            this.scanBtn.innerHTML = '<span class="btn-icon">🔍</span> Scan for Devices';
            this.updateUI();
        }
    }

    /**
     * Handle device disconnection
     */
    private async handleDisconnect(): Promise<void> {
        try {
            await this.bluetoothService.disconnect();
        } catch (error) {
            console.error('Disconnect failed:', error);
            this.addErrorMessage(`Disconnect failed: ${error instanceof Error ? error.message : 'Unknown error'}`);
        }
    }

    /**
     * Handle sending a message
     */
    private async handleSendMessage(): Promise<void> {
        const message = this.messageInput.value.trim();
        if (!message) return;

        try {
            await this.bluetoothService.sendMessage(message);
            this.messageInput.value = '';
        } catch (error) {
            console.error('Send failed:', error);
        }
    }

    /**
     * Send a quick action message
     */
    private async sendQuickMessage(message: string): Promise<void> {
        try {
            await this.bluetoothService.sendMessage(message);
        } catch (error) {
            console.error('Quick message send failed:', error);
        }
    }

    /**
     * Add a message to the log
     * For received/sent messages, append text directly like a serial monitor
     * For system/error messages, show as separate entries
     */
    private addMessageToLog(message: BluetoothMessage): void {
        // For system and error messages, show as separate entries
        if (message.type === 'system' || message.type === 'error') {
            const messageEl = document.createElement('div');
            messageEl.className = `message ${message.type}`;
            
            const timestamp = message.timestamp.toLocaleTimeString();
            messageEl.innerHTML = `
                <span class="timestamp">[${timestamp}]</span>
                <span class="content">${this.escapeHtml(message.content)}</span>
            `;

            this.messageLog.appendChild(messageEl);
            this.scrollToBottom();
            return;
        }

        // For received/sent messages, append text directly (serial monitor style)
        // Only add newlines when they exist in the message content
        const escapedContent = this.escapeHtml(message.content);
        
        // Check if messageLog has a text node for comms output, or create one
        let commsTextNode = this.messageLog.querySelector('.comms-output') as HTMLElement;
        if (!commsTextNode) {
            commsTextNode = document.createElement('div');
            commsTextNode.className = 'comms-output';
            commsTextNode.style.whiteSpace = 'pre-wrap';
            commsTextNode.style.fontFamily = 'Courier New, monospace';
            commsTextNode.style.color = '#2d3748';
            this.messageLog.appendChild(commsTextNode);
        }

        // Append the message content directly (preserving newlines from the message)
        commsTextNode.textContent += escapedContent;
        
        this.scrollToBottom();
    }

    /**
     * Add a system message
     */
    private addSystemMessage(content: string): void {
        this.addMessageToLog({
            timestamp: new Date(),
            type: 'system',
            content
        });
    }

    /**
     * Add an error message
     */
    private addErrorMessage(content: string): void {
        this.addMessageToLog({
            timestamp: new Date(),
            type: 'error',
            content
        });
    }

    /**
     * Clear the message log
     * @param silent If true, don't add a system message after clearing
     */
    private clearMessageLog(silent: boolean = false): void {
        this.messageLog.innerHTML = '';
    }

    /**
     * Save the message log to a text file
     */
    private saveLogToFile(): void {
        try {
            // Collect all text content from the message log
            let logContent = '';
            
            // Get all message elements
            const messages = this.messageLog.querySelectorAll('.message');
            const commsOutput = this.messageLog.querySelector('.comms-output');
            
            // Add system/error messages with timestamps
            messages.forEach((msg) => {
                const timestamp = msg.querySelector('.timestamp')?.textContent || '';
                const content = msg.querySelector('.content')?.textContent || '';
                if (timestamp && content) {
                    logContent += `${timestamp} ${content}\n`;
                }
            });
            
            // Add comms output (received/sent messages)
            if (commsOutput) {
                const commsText = commsOutput.textContent || '';
                if (commsText.trim()) {
                    logContent += '\n--- Communication Data ---\n';
                    logContent += commsText;
                }
            }
            
            // If no content, add a message
            if (!logContent.trim()) {
                logContent = 'Message log is empty.\n';
            }
            
            // Create a blob and download
            const blob = new Blob([logContent], { type: 'text/plain' });
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            
            // Generate filename with timestamp
            const timestamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, -5);
            a.download = `bluetooth-log-${timestamp}.txt`;
            
            document.body.appendChild(a);
            a.click();
            document.body.removeChild(a);
            URL.revokeObjectURL(url);
            
            this.addSystemMessage('Log saved to file');
        } catch (error) {
            console.error('Save failed:', error);
            this.addErrorMessage(`Failed to save log: ${error instanceof Error ? error.message : 'Unknown error'}`);
        }
    }

    /**
     * Update connection status indicator
     */
    private updateConnectionStatus(status: 'connected' | 'connecting' | 'disconnected'): void {
        this.connectionStatus.className = `status ${status}`;
        
        const statusText = this.connectionStatus.querySelector('.status-text')!;
        switch (status) {
            case 'connected':
                statusText.textContent = 'Connected';
                break;
            case 'connecting':
                statusText.textContent = 'Connecting...';
                break;
            case 'disconnected':
                statusText.textContent = 'Disconnected';
                break;
        }
    }

    /**
     * Update device information display
     */
    private updateDeviceInfo(info: DeviceInfo | null): void {
        if (info) {
            this.deviceInfo.classList.remove('hidden');
            this.deviceNameEl.textContent = info.name;
            this.deviceIdEl.textContent = info.id;
            this.gattStatusEl.textContent = info.gattConnected ? 'Yes' : 'No';
            this.servicesCountEl.textContent = info.services.toString();
            this.signalStrengthEl.textContent = info.signalStrength ? `${info.signalStrength} dBm` : '-';
            this.mtuEl.textContent = info.mtu ? `${info.mtu} bytes` : '-';
            this.maxMessageLengthEl.textContent = info.maxValueLength ? `${info.maxValueLength} bytes` : '-';
            
            this.updateConnectionStatus(info.connected ? 'connected' : 'disconnected');
        } else {
            this.deviceInfo.classList.add('hidden');
            this.deviceNameEl.textContent = '-';
            this.deviceIdEl.textContent = '-';
            this.gattStatusEl.textContent = 'No';
            this.servicesCountEl.textContent = '0';
            this.signalStrengthEl.textContent = '-';
            this.mtuEl.textContent = '-';
            this.maxMessageLengthEl.textContent = '-';
            
            this.updateConnectionStatus('disconnected');
        }
    }

    /**
     * Update UI state based on connection status
     */
    private updateUI(): void {
        const isConnected = this.bluetoothService.isConnected();
        const canSendMessages = this.bluetoothService.canSendMessages();

        // Update button states
        this.disconnectBtn.disabled = !isConnected;
        this.sendBtn.disabled = !canSendMessages;
        this.messageInput.disabled = !canSendMessages;

        // Update quick action buttons
        this.quickActionBtns.forEach(btn => {
            btn.disabled = !canSendMessages;
        });

        // Encoding selection availability
        this.encodingSelect.disabled = !isConnected;

        // Update input placeholder
        if (canSendMessages) {
            this.messageInput.placeholder = 'Enter message to send...';
        } else if (isConnected) {
            this.messageInput.placeholder = 'Device connected but messaging not available...';
        } else {
            this.messageInput.placeholder = 'Connect to a device first...';
        }
    }

    /**
     * Scroll to bottom of message log if autoscroll is enabled
     */
    private scrollToBottom(): void {
        if (this.autoscrollCheckbox.checked) {
            this.messageLog.scrollTop = this.messageLog.scrollHeight;
        }
    }

    /**
     * Escape HTML to prevent XSS
     */
    private escapeHtml(text: string): string {
        const div = document.createElement('div');
        div.textContent = text;
        return div.innerHTML;
    }
}

// Initialize the application when DOM is loaded
document.addEventListener('DOMContentLoaded', () => {
    try {
        new BluetoothWebInterface();
    } catch (error) {
        console.error('Failed to initialize Bluetooth Web Interface:', error);
        
        // Show error message to user
        const messageLog = document.getElementById('messageLog');
        if (messageLog) {
            messageLog.innerHTML = `
                <div class="message error">
                    <span class="timestamp">[Error]</span>
                    <span class="content">Failed to initialize: ${error instanceof Error ? error.message : 'Unknown error'}</span>
                </div>
            `;
        }
    }
});

