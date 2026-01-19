/**
 * Bluetooth Web Interface Service
 * Handles Web Bluetooth API communication for Chrome browser
 */

export interface BluetoothMessage {
    timestamp: Date;
    type: 'sent' | 'received' | 'system' | 'error';
    content: string;
}

export interface DeviceInfo {
    id: string;
    name: string;
    connected: boolean;
    gattConnected: boolean;
    services: number;
    signalStrength?: number;
    mtu?: number;
    maxValueLength?: number;
}

type EncodingOption = 'utf-8' | 'ascii';

interface ServiceProfile {
    name: string;
    serviceUuid: BluetoothServiceUUID;
    txCharacteristicUuid?: BluetoothCharacteristicUUID;
    rxCharacteristicUuid?: BluetoothCharacteristicUUID;
}

export class BluetoothService {
    private device: BluetoothDevice | null = null;
    private server: BluetoothRemoteGATTServer | null = null;
    private characteristic: BluetoothRemoteGATTCharacteristic | null = null;
    private notificationCharacteristic: BluetoothRemoteGATTCharacteristic | null = null;
    private messageCallbacks: ((message: BluetoothMessage) => void)[] = [];
    private statusCallbacks: ((info: DeviceInfo | null) => void)[] = [];
    private mtu: number = 247; // Default to 247 bytes MTU (244 bytes payload + 3 overhead)
    private maxValueLength: number = 244; // Default characteristic value length
    private receiveBuffer: string = ''; // Buffer for accumulating received data chunks
    private receiveBufferTimeout: number | null = null; // Timeout for flushing buffer
    private readonly serviceProfiles: ServiceProfile[] = [
        {
            name: 'Nordic UART Service',
            serviceUuid: '6e400001-b5a3-f393-e0a9-e50e24dcca9e',
            txCharacteristicUuid: '6e400002-b5a3-f393-e0a9-e50e24dcca9e',
            rxCharacteristicUuid: '6e400003-b5a3-f393-e0a9-e50e24dcca9e'
        },
        {
            name: 'Yodi BLE Service',
            serviceUuid: '569a1101-b87f-490c-92cb-11ba5ea5167c',
            txCharacteristicUuid: '569a2001-b87f-490c-92cb-11ba5ea5167c',
            rxCharacteristicUuid: '569a2000-b87f-490c-92cb-11ba5ea5167c'
        }
    ];
    private encoding: EncodingOption = 'ascii';

    constructor() {
        this.checkBluetoothSupport();
    }

    /**
     * Update encoding for message transmission
     */
    setEncoding(encoding: EncodingOption): void {
        this.encoding = encoding;
    }

    /**
     * Check if Web Bluetooth API is supported
     */
    private checkBluetoothSupport(): void {
        if (!navigator.bluetooth) {
            throw new Error('Web Bluetooth API is not supported in this browser');
        }
    }

    /**
     * Scan for and connect to a Bluetooth device
     */
    async scanAndConnect(): Promise<void> {
        try {
            this.emitMessage({
                timestamp: new Date(),
                type: 'system',
                content: 'Scanning for Bluetooth devices...'
            });

            const requestedServices = Array.from(new Set([
                ...this.serviceProfiles.map(profile => profile.serviceUuid),
                'battery_service',
                'device_information',
                'generic_access',
                'generic_attribute'
            ]));

            // Request device with optional services
            this.device = await navigator.bluetooth.requestDevice({
                acceptAllDevices: true,
                optionalServices: requestedServices
            });

            this.emitMessage({
                timestamp: new Date(),
                type: 'system',
                content: `Found device: ${this.device.name || 'Unknown Device'}`
            });

            // Set up disconnect handler
            this.device.addEventListener('gattserverdisconnected', this.onDisconnected.bind(this));

            // Connect to GATT server
            await this.connectToGATT();

        } catch (error) {
            const errorMessage = error instanceof Error ? error.message : 'Unknown error occurred';
            this.emitMessage({
                timestamp: new Date(),
                type: 'error',
                content: `Connection failed: ${errorMessage}`
            });
            throw error;
        }
    }

    /**
     * Connect to GATT server and set up characteristics
     */
    private async connectToGATT(): Promise<void> {
        if (!this.device) {
            throw new Error('No device selected');
        }

        try {
            this.emitMessage({
                timestamp: new Date(),
                type: 'system',
                content: 'Connecting to GATT server...'
            });

            this.server = await this.device.gatt!.connect();
            
            this.emitMessage({
                timestamp: new Date(),
                type: 'system',
                content: 'Connected to GATT server'
            });

            // Negotiate MTU for larger message sizes
            await this.negotiateMTU();

            // Try to connect to serial service for messaging
            await this.setupSerialService();
            
            this.updateDeviceInfo();

        } catch (error) {
            const errorMessage = error instanceof Error ? error.message : 'GATT connection failed';
            this.emitMessage({
                timestamp: new Date(),
                type: 'error',
                content: `GATT connection failed: ${errorMessage}`
            });
            
            // Try alternative connection method
            await this.setupAlternativeService();
        }
    }

    /**
     * Try known service profiles for messaging (Nordic UART, Yodi, etc.)
     */
    private async setupSerialService(): Promise<void> {
        if (!this.server) return;

        for (const profile of this.serviceProfiles) {
            const connected = await this.tryProfile(profile);
            if (connected) {
                this.emitMessage({
                    timestamp: new Date(),
                    type: 'system',
                    content: `${profile.name} connected - ready for messaging`
                });
                return;
            }
        }

        throw new Error('Serial service not available');
    }

    private async tryProfile(profile: ServiceProfile): Promise<boolean> {
        if (!this.server) return false;

        try {
            const service = await this.server.getPrimaryService(profile.serviceUuid);

            const txCharacteristic = profile.txCharacteristicUuid
                ? await service.getCharacteristic(profile.txCharacteristicUuid)
                : await this.findWritableCharacteristic(service);

            if (!txCharacteristic) {
                throw new Error('Writable characteristic not found');
            }

            const rxCharacteristic = profile.rxCharacteristicUuid
                ? await service.getCharacteristic(profile.rxCharacteristicUuid)
                : await this.findNotifiableCharacteristic(service);

            this.characteristic = txCharacteristic;

            // Get maximum value length for this characteristic
            // This is the actual limit we can use for writing
            const charAny = txCharacteristic as any;
            let detectedMaxLength = 0;
            
            // Try to get maxValueLength from characteristic
            if ('maxValueLength' in charAny && charAny.maxValueLength) {
                detectedMaxLength = charAny.maxValueLength;
            }
            
            // If detected value is very small (likely default), use our negotiated MTU
            // Many devices report 20 bytes as maxValueLength even when MTU is larger
            if (detectedMaxLength <= 23) {
                // Use our negotiated MTU-based calculation (247 bytes = 244 bytes payload)
                this.maxValueLength = this.mtu - 3; // 247 - 3 = 244 bytes
                this.emitMessage({
                    timestamp: new Date(),
                    type: 'system',
                    content: `Characteristic reports small max length (${detectedMaxLength} bytes). Using negotiated MTU: ${this.mtu} bytes (max payload: ${this.maxValueLength} bytes)`
                });
            } else if (detectedMaxLength < 244) {
                // If detected is larger than default but smaller than our target, use detected
                this.maxValueLength = detectedMaxLength;
                this.mtu = this.maxValueLength + 3;
                this.emitMessage({
                    timestamp: new Date(),
                    type: 'system',
                    content: `Characteristic max value length: ${this.maxValueLength} bytes (MTU: ~${this.mtu} bytes) - smaller than target 247 bytes`
                });
            } else {
                // Use the detected value if it's at least our target or larger
                this.maxValueLength = Math.max(244, detectedMaxLength);
                this.mtu = this.maxValueLength + 3;
                this.emitMessage({
                    timestamp: new Date(),
                    type: 'system',
                    content: `Characteristic max value length: ${this.maxValueLength} bytes (MTU: ~${this.mtu} bytes)`
                });
            }
            
            // Final check: ensure we're using at least 244 bytes (247 MTU target)
            if (this.maxValueLength < 244) {
                // Force our target of 244 bytes payload (247 bytes MTU)
                this.maxValueLength = 244;
                this.mtu = 247;
                this.emitMessage({
                    timestamp: new Date(),
                    type: 'system',
                    content: `Enforcing target MTU: ${this.mtu} bytes (max payload: ${this.maxValueLength} bytes)`
                });
            }

            if (rxCharacteristic) {
                if (this.notificationCharacteristic) {
                    this.notificationCharacteristic.removeEventListener('characteristicvaluechanged', this.onDataReceivedBound);
                }

                this.notificationCharacteristic = rxCharacteristic;
                await rxCharacteristic.startNotifications();
                rxCharacteristic.addEventListener('characteristicvaluechanged', this.onDataReceivedBound);
            }

            return true;
        } catch {
            return false;
        }
    }

    private onDataReceivedBound = this.onDataReceived.bind(this);

    private async findWritableCharacteristic(service: BluetoothRemoteGATTService): Promise<BluetoothRemoteGATTCharacteristic | null> {
        const characteristics = await service.getCharacteristics();
        return characteristics.find(char => char.properties.write || char.properties.writeWithoutResponse) || null;
    }

    private async findNotifiableCharacteristic(service: BluetoothRemoteGATTService): Promise<BluetoothRemoteGATTCharacteristic | null> {
        const characteristics = await service.getCharacteristics();
        return characteristics.find(char => char.properties.notify || char.properties.indicate) || null;
    }

    /**
     * Setup alternative service if serial service is not available
     */
    private async setupAlternativeService(): Promise<void> {
        if (!this.server) return;

        try {
            // Get all available services
            const services = await this.server.getPrimaryServices();
            
            this.emitMessage({
                timestamp: new Date(),
                type: 'system',
                content: `Found ${services.length} services. Device connected but messaging may be limited.`
            });

            // Try to find any writable characteristic
            for (const service of services) {
                try {
                    const characteristics = await service.getCharacteristics();
                    for (const char of characteristics) {
                        if (char.properties.write || char.properties.writeWithoutResponse) {
                            this.characteristic = char;
                            this.emitMessage({
                                timestamp: new Date(),
                                type: 'system',
                                content: `Using alternative characteristic for messaging`
                            });
                            return;
                        }
                    }
                } catch (e) {
                    // Continue to next service
                }
            }

            this.emitMessage({
                timestamp: new Date(),
                type: 'system',
                content: 'Connected but no writable characteristics found'
            });

        } catch (error) {
            this.emitMessage({
                timestamp: new Date(),
                type: 'error',
                content: 'Failed to set up alternative service'
            });
        }
    }

    /**
     * Negotiate MTU (Maximum Transmission Unit) for larger message sizes
     */
    private async negotiateMTU(): Promise<void> {
        if (!this.device || !this.server) return;

        try {
            // Request MTU of 247 bytes (common maximum for BLE 4.0+)
            // This provides 244 bytes of payload (247 - 3 bytes ATT overhead)
            let requestedMTU = 247;
            
            // Try multiple MTU negotiation approaches
            const gatt = this.device.gatt as any;
            const server = this.server as any;
            
            // Approach 1: Try server-level MTU exchange
            if (server && typeof server.exchangeMTU === 'function') {
                try {
                    const negotiatedMTU = await server.exchangeMTU(requestedMTU);
                    if (negotiatedMTU && negotiatedMTU > 23) {
                        this.mtu = negotiatedMTU;
                        this.maxValueLength = this.mtu - 3;
                        this.emitMessage({
                            timestamp: new Date(),
                            type: 'system',
                            content: `MTU negotiated via server: ${this.mtu} bytes (max payload: ${this.maxValueLength} bytes)`
                        });
                        return;
                    }
                } catch (e) {
                    // Server MTU exchange not available
                }
            }
            
            // Approach 2: Try GATT-level MTU exchange
            if (gatt && typeof gatt.exchangeMTU === 'function') {
                try {
                    const negotiatedMTU = await gatt.exchangeMTU(requestedMTU);
                    if (negotiatedMTU && negotiatedMTU > 23) {
                        this.mtu = negotiatedMTU;
                        this.maxValueLength = this.mtu - 3;
                        this.emitMessage({
                            timestamp: new Date(),
                            type: 'system',
                            content: `MTU negotiated via GATT: ${this.mtu} bytes (max payload: ${this.maxValueLength} bytes)`
                        });
                        return;
                    }
                } catch (e) {
                    // GATT MTU exchange not available
                }
            }
            
            // Approach 3: Try device-level MTU request
            if (this.device && typeof (this.device as any).requestMTU === 'function') {
                try {
                    const negotiatedMTU = await (this.device as any).requestMTU(requestedMTU);
                    if (negotiatedMTU && negotiatedMTU > 23) {
                        this.mtu = negotiatedMTU;
                        this.maxValueLength = this.mtu - 3;
                        this.emitMessage({
                            timestamp: new Date(),
                            type: 'system',
                            content: `MTU negotiated via device: ${this.mtu} bytes (max payload: ${this.maxValueLength} bytes)`
                        });
                        return;
                    }
                } catch (e) {
                    // Device MTU request not available
                }
            }
            
            // Approach 4: Check if server has MTU property
            if (server && 'mtu' in server && server.mtu > 23) {
                this.mtu = server.mtu;
                this.maxValueLength = this.mtu - 3;
                this.emitMessage({
                    timestamp: new Date(),
                    type: 'system',
                    content: `MTU from server property: ${this.mtu} bytes (max payload: ${this.maxValueLength} bytes)`
                });
                return;
            }

            // If no negotiation worked, use 247 bytes as default
            // This is the standard maximum for BLE 4.0+ devices
            this.mtu = 247; // Standard maximum MTU for BLE 4.0+
            this.maxValueLength = 244; // MTU - 3 bytes overhead (247 - 3 = 244)
            
            this.emitMessage({
                timestamp: new Date(),
                type: 'system',
                content: `Using default MTU: ${this.mtu} bytes (max payload: ${this.maxValueLength} bytes). Actual MTU will be detected from characteristic.`
            });

        } catch (error) {
            // Fall back to 247 bytes default
            this.mtu = 247;
            this.maxValueLength = 244;
            this.emitMessage({
                timestamp: new Date(),
                type: 'system',
                content: `MTU negotiation failed, using default: ${this.mtu} bytes (max payload: ${this.maxValueLength} bytes)`
            });
        }
    }

    /**
     * Send a message to the connected device
     * Automatically chunks large messages if they exceed the MTU
     */
    async sendMessage(message: string): Promise<void> {
        if (!this.characteristic) {
            throw new Error('No characteristic available for writing');
        }

        try {
            const data = this.encodeMessage(message);
            const dataArray = new Uint8Array(data);
            const chunkSize = this.maxValueLength;

            // If message fits in one chunk, send it directly
            if (dataArray.length <= chunkSize) {
                await this.writeChunk(dataArray);
            } else {
                // Split message into chunks
                const numChunks = Math.ceil(dataArray.length / chunkSize);
                this.emitMessage({
                    timestamp: new Date(),
                    type: 'system',
                    content: `Sending large message (${dataArray.length} bytes) in ${numChunks} chunks (${chunkSize} bytes per chunk)`
                });

                for (let i = 0; i < dataArray.length; i += chunkSize) {
                    const chunk = dataArray.slice(i, i + chunkSize);
                    await this.writeChunk(chunk);
                    
                    // Adaptive delay: shorter delay for larger MTUs (they can handle more throughput)
                    // For small MTUs (< 50), use 20ms delay
                    // For medium MTUs (50-150), use 10ms delay  
                    // For large MTUs (> 150), use 5ms delay
                    if (i + chunkSize < dataArray.length) {
                        const delay = this.maxValueLength < 50 ? 20 : 
                                     this.maxValueLength < 150 ? 10 : 5;
                        await new Promise(resolve => setTimeout(resolve, delay));
                    }
                }
                
                this.emitMessage({
                    timestamp: new Date(),
                    type: 'system',
                    content: `Message sent successfully (${dataArray.length} bytes in ${numChunks} chunks)`
                });
            }
            
            this.emitMessage({
                timestamp: new Date(),
                type: 'sent',
                content: message
            });

        } catch (error) {
            const errorMessage = error instanceof Error ? error.message : 'Send failed';
            this.emitMessage({
                timestamp: new Date(),
                type: 'error',
                content: `Failed to send message: ${errorMessage}`
            });
            throw error;
        }
    }

    /**
     * Write a single chunk of data to the characteristic
     */
    private async writeChunk(chunk: Uint8Array): Promise<void> {
        if (!this.characteristic) {
            throw new Error('No characteristic available for writing');
        }

        // Create a new ArrayBuffer from the Uint8Array to ensure proper type
        // Copy the data to a new ArrayBuffer to avoid SharedArrayBuffer issues
        const buffer = new ArrayBuffer(chunk.length);
        new Uint8Array(buffer).set(chunk);

        if (this.characteristic.properties.write) {
            await this.characteristic.writeValue(buffer);
        } else if (this.characteristic.properties.writeWithoutResponse) {
            await this.characteristic.writeValueWithoutResponse(buffer);
        } else {
            throw new Error('Characteristic does not support writing');
        }
    }

    /**
     * Handle received data from device
     * Buffers incoming chunks to handle messages split across multiple BLE packets
     */
    private onDataReceived(event: Event): void {
        const target = event.target as BluetoothRemoteGATTCharacteristic;
        const value = target.value;

        if (value) {
            const chunk = this.decodeMessage(value);
            
            // Add chunk to buffer
            this.receiveBuffer += chunk;
            
            // Clear any existing timeout
            if (this.receiveBufferTimeout !== null) {
                clearTimeout(this.receiveBufferTimeout);
                this.receiveBufferTimeout = null;
            }
            
            // Process buffer for complete messages (handle all delimiters)
            let processed = true;
            while (processed) {
                processed = false;
                
                // Handle \r\n (Windows line ending) first
                let delimiterIndex = this.receiveBuffer.indexOf('\r\n');
                if (delimiterIndex !== -1) {
                    // Extract complete message (including delimiter)
                    const completeMessage = this.receiveBuffer.substring(0, delimiterIndex + 2);
                    this.receiveBuffer = this.receiveBuffer.substring(delimiterIndex + 2);
                    
                    // Emit the complete message
                    this.emitMessage({
                        timestamp: new Date(),
                        type: 'received',
                        content: completeMessage
                    });
                    
                    processed = true;
                    continue;
                }
                
                // Check for standalone newline
                let newlineIndex = this.receiveBuffer.indexOf('\n');
                if (newlineIndex !== -1) {
                    // Extract complete message (including newline)
                    const completeMessage = this.receiveBuffer.substring(0, newlineIndex + 1);
                    this.receiveBuffer = this.receiveBuffer.substring(newlineIndex + 1);
                    
                    // Emit the complete message
                    this.emitMessage({
                        timestamp: new Date(),
                        type: 'received',
                        content: completeMessage
                    });
                    
                    processed = true;
                    continue;
                }
                
                // Check for standalone carriage return
                let crIndex = this.receiveBuffer.indexOf('\r');
                if (crIndex !== -1) {
                    // Extract complete message (including carriage return)
                    const completeMessage = this.receiveBuffer.substring(0, crIndex + 1);
                    this.receiveBuffer = this.receiveBuffer.substring(crIndex + 1);
                    
                    // Emit the complete message
                    this.emitMessage({
                        timestamp: new Date(),
                        type: 'received',
                        content: completeMessage
                    });
                    
                    processed = true;
                    continue;
                }
            }
            
            // If buffer is getting large (over 10KB), flush it to prevent memory issues
            if (this.receiveBuffer.length > 10240) {
                this.emitMessage({
                    timestamp: new Date(),
                    type: 'received',
                    content: this.receiveBuffer
                });
                this.receiveBuffer = '';
            } else if (this.receiveBuffer.length > 0) {
                // Set a timeout to flush remaining buffer if no more data arrives
                // This handles cases where messages don't end with delimiters
                // Use a longer timeout (100ms) to allow multiple chunks to arrive
                this.receiveBufferTimeout = window.setTimeout(() => {
                    if (this.receiveBuffer.length > 0) {
                        this.emitMessage({
                            timestamp: new Date(),
                            type: 'received',
                            content: this.receiveBuffer
                        });
                        this.receiveBuffer = '';
                    }
                    this.receiveBufferTimeout = null;
                }, 100); // 100ms timeout - allows time for multiple chunks to arrive
            }
        }
    }

    private encodeMessage(message: string): ArrayBuffer {
        if (this.encoding === 'ascii') {
            const buffer = new ArrayBuffer(message.length);
            const bytes = new Uint8Array(buffer);
            for (let i = 0; i < message.length; i++) {
                const code = message.charCodeAt(i);
                bytes[i] = code < 128 ? code : 63; // '?' for out-of-range
            }
            return buffer;
        }
        return new TextEncoder().encode(message).buffer;
    }

    private decodeMessage(value: DataView): string {
        if (this.encoding === 'ascii') {
            let result = '';
            for (let i = 0; i < value.byteLength; i++) {
                result += String.fromCharCode(value.getUint8(i));
            }
            return result;
        }
        const decoder = new TextDecoder();
        return decoder.decode(value);
    }

    /**
     * Handle device disconnection
     */
    private onDisconnected(): void {
        this.emitMessage({
            timestamp: new Date(),
            type: 'system',
            content: 'Device disconnected'
        });

        this.cleanup();
        this.updateDeviceInfo();
    }

    /**
     * Disconnect from the device
     */
    async disconnect(): Promise<void> {
        if (this.server && this.server.connected) {
            this.server.disconnect();
        }
        this.cleanup();
        
        this.emitMessage({
            timestamp: new Date(),
            type: 'system',
            content: 'Disconnected from device'
        });
    }

    /**
     * Clean up connections and references
     */
    private cleanup(): void {
        if (this.notificationCharacteristic) {
            this.notificationCharacteristic.removeEventListener('characteristicvaluechanged', this.onDataReceivedBound);
        }
        
        // Clear receive buffer and timeout
        if (this.receiveBufferTimeout !== null) {
            clearTimeout(this.receiveBufferTimeout);
            this.receiveBufferTimeout = null;
        }
        
        // Flush any remaining buffered data
        if (this.receiveBuffer.length > 0) {
            this.emitMessage({
                timestamp: new Date(),
                type: 'received',
                content: this.receiveBuffer
            });
            this.receiveBuffer = '';
        }
        
        this.characteristic = null;
        this.notificationCharacteristic = null;
        this.server = null;
        this.device = null;
        this.mtu = 247; // Reset to default
        this.maxValueLength = 244; // Reset to default
    }

    /**
     * Get current device information
     */
    getDeviceInfo(): DeviceInfo | null {
        if (!this.device) return null;

        return {
            id: this.device.id,
            name: this.device.name || 'Unknown Device',
            connected: this.device.gatt?.connected || false,
            gattConnected: this.server?.connected || false,
            services: 0, // Will be updated when services are discovered
            mtu: this.mtu,
            maxValueLength: this.maxValueLength
        };
    }

    /**
     * Update and emit device information
     */
    private async updateDeviceInfo(): Promise<void> {
        const info = this.getDeviceInfo();
        if (info && this.server?.connected) {
            try {
                const services = await this.server.getPrimaryServices();
                info.services = services.length;
            } catch (e) {
                // Services count will remain 0
            }
        }
        
        this.statusCallbacks.forEach(callback => callback(info));
    }

    /**
     * Check if device is connected
     */
    isConnected(): boolean {
        return this.device?.gatt?.connected || false;
    }

    /**
     * Check if messaging is available
     */
    canSendMessages(): boolean {
        return this.isConnected() && this.characteristic !== null;
    }

    /**
     * Subscribe to message events
     */
    onMessage(callback: (message: BluetoothMessage) => void): void {
        this.messageCallbacks.push(callback);
    }

    /**
     * Subscribe to status updates
     */
    onStatusUpdate(callback: (info: DeviceInfo | null) => void): void {
        this.statusCallbacks.push(callback);
    }

    /**
     * Emit a message to all subscribers
     */
    private emitMessage(message: BluetoothMessage): void {
        this.messageCallbacks.forEach(callback => callback(message));
    }

    /**
     * Get available Bluetooth devices (if supported)
     */
    async getAvailableDevices(): Promise<BluetoothDevice[]> {
        try {
            if ('getDevices' in navigator.bluetooth) {
                return await (navigator.bluetooth as any).getDevices();
            }
            return [];
        } catch (error) {
            return [];
        }
    }
}

