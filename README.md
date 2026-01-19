# Bluetooth Web Interface

A modern, responsive web interface for communicating with Bluetooth devices using the Web Bluetooth API. Built with TypeScript and designed specifically for Chrome browser.

## Features

- 🔍 **Device Discovery**: Scan and connect to nearby Bluetooth devices
- 💬 **Bidirectional Communication**: Send and receive messages from connected devices
- 📱 **Responsive Design**: Works on desktop and mobile devices
- 🎨 **Modern UI**: Clean, intuitive interface with real-time status updates
- 🔧 **TypeScript**: Full type safety and excellent developer experience
- 🛡️ **Error Handling**: Comprehensive error handling and user feedback

## Browser Requirements

- **Chrome 56+** (recommended: latest version)
- **Edge 79+**
- **Opera 43+**
- **Android Chrome 56+**

⚠️ **Important**: This application requires HTTPS to access the Web Bluetooth API. Use `https://localhost` or deploy to a secure server.

## Quick Start

### 1. Clone and Install

```bash
git clone <repository-url>
cd bluetooth-web-interface
npm install
```

### 2. Build the Project

```bash
npm run build
```

### 3. Serve the Application

```bash
npm run serve
```

The application will be available at `http://localhost:8080`

### 4. Development Mode

For development with auto-rebuild:

```bash
npm run dev
```

## Usage

### Connecting to a Device

1. Click **"Scan for Devices"** to open the device selection dialog
2. Choose your Bluetooth device from the list
3. Wait for the connection to establish
4. The status indicator will show "Connected" when ready

### Sending Messages

- Type your message in the input field and click **"Send"**
- Use **Enter** key as a shortcut to send messages
- Use quick action buttons for common messages
- Messages appear in the log with timestamps

### Receiving Messages

- Incoming messages automatically appear in the message log
- Messages are color-coded by type (sent, received, system, error)
- The log auto-scrolls to show the latest messages

## Supported Bluetooth Services

The interface primarily uses the **Nordic UART Service (NUS)** for messaging:

- **Service UUID**: `6e400001-b5a3-f393-e0a9-e50e24dcca9e`
- **TX Characteristic**: `6e400002-b5a3-f393-e0a9-e50e24dcca9e` (Write)
- **RX Characteristic**: `6e400003-b5a3-f393-e0a9-e50e24dcca9e` (Notify)

If NUS is not available, the interface will attempt to find alternative writable characteristics.

## Project Structure

```
bluetooth-web-interface/
├── src/
│   ├── bluetooth-service.ts    # Core Bluetooth functionality
│   └── main.ts                 # UI logic and event handling
├── dist/                       # Compiled JavaScript (generated)
├── index.html                  # Main HTML file
├── styles.css                  # CSS styling
├── package.json               # Node.js dependencies
├── tsconfig.json              # TypeScript configuration
└── README.md                  # This file
```

## API Reference

### BluetoothService Class

#### Methods

- `scanAndConnect()`: Scan for and connect to a Bluetooth device
- `sendMessage(message: string)`: Send a text message to the connected device
- `disconnect()`: Disconnect from the current device
- `isConnected()`: Check if a device is currently connected
- `canSendMessages()`: Check if messaging is available
- `getDeviceInfo()`: Get information about the connected device

#### Events

- `onMessage(callback)`: Subscribe to message events (sent, received, system, error)
- `onStatusUpdate(callback)`: Subscribe to device status updates

### Message Types

```typescript
interface BluetoothMessage {
    timestamp: Date;
    type: 'sent' | 'received' | 'system' | 'error';
    content: string;
}
```

### Device Information

```typescript
interface DeviceInfo {
    id: string;
    name: string;
    connected: boolean;
    gattConnected: boolean;
    services: number;
    signalStrength?: number;
}
```

## Troubleshooting

### Common Issues

**"Web Bluetooth API is not supported"**
- Ensure you're using a supported browser (Chrome 56+)
- Make sure you're serving the page over HTTPS

**"User cancelled the requestDevice() chooser"**
- User closed the device selection dialog
- Try scanning again

**"GATT Server is disconnected"**
- Device went out of range or was turned off
- Try reconnecting to the device

**"No characteristic available for writing"**
- Device doesn't support the expected Bluetooth services
- Check if your device implements Nordic UART Service or similar

### Enable Bluetooth Debugging

In Chrome, go to `chrome://bluetooth-internals/` to:
- View detailed Bluetooth logs
- See available devices and services
- Debug connection issues

## Security Considerations

- The Web Bluetooth API requires user permission for each device connection
- Only HTTPS sites can access Bluetooth functionality
- Device access is limited to explicitly requested services
- No background scanning - user interaction is required

## Browser Compatibility

| Browser | Version | Support |
|---------|---------|---------|
| Chrome | 56+ | ✅ Full |
| Edge | 79+ | ✅ Full |
| Firefox | - | ❌ Not supported |
| Safari | - | ❌ Not supported |
| Opera | 43+ | ✅ Full |

## Contributing

1. Fork the repository
2. Create a feature branch (`git checkout -b feature/amazing-feature`)
3. Commit your changes (`git commit -m 'Add some amazing feature'`)
4. Push to the branch (`git push origin feature/amazing-feature`)
5. Open a Pull Request

## License

This project is licensed under the MIT License - see the [LICENSE](LICENSE) file for details.

## Acknowledgments

- [Web Bluetooth API Specification](https://webbluetoothcg.github.io/web-bluetooth/)
- [Nordic UART Service](https://developer.nordicsemi.com/nRF_Connect_SDK/doc/latest/nrf/libraries/bluetooth_services/services/nus.html)
- [Chrome Web Bluetooth Samples](https://googlechrome.github.io/samples/web-bluetooth/)

