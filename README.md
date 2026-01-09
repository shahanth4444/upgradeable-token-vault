# Production-Grade Upgradeable Smart Contract System

[![Tests](https://img.shields.io/badge/tests-79%20passing-brightgreen)](test/)
[![Solidity](https://img.shields.io/badge/solidity-0.8.22-blue)](https://soliditylang.org/)
[![OpenZeppelin](https://img.shields.io/badge/OpenZeppelin-5.0.1-purple)](https://openzeppelin.com/)
[![License](https://img.shields.io/badge/license-MIT-green)](LICENSE)

A production-ready implementation of an upgradeable TokenVault protocol using the UUPS (Universal Upgradeable Proxy Standard) pattern. This project demonstrates enterprise-level smart contract development with comprehensive upgrade lifecycle management across three versions.

## 🏗️ System Architecture

### High-Level Architecture

```mermaid
graph TB
    subgraph "User Interaction Layer"
        U[Users]
    end
    
    subgraph "Proxy Layer"
        P[UUPS Proxy Contract]
        P -->|delegatecall| I
    end
    
    subgraph "Implementation Layer"
        I[Current Implementation]
        V1[TokenVaultV1]
        V2[TokenVaultV2]
        V3[TokenVaultV3]
        I -.->|can upgrade to| V1
        I -.->|can upgrade to| V2
        I -.->|can upgrade to| V3
    end
    
    subgraph "Storage Layer"
        S[Proxy Storage]
        S -->|stores| STATE[User Balances<br/>Total Deposits<br/>Yield Data<br/>Withdrawal Requests]
    end
    
    U -->|interact with| P
    P -->|reads/writes| S
    
    style P fill:#4CAF50
    style I fill:#2196F3
    style S fill:#FF9800
```

### Upgrade Flow

```mermaid
sequenceDiagram
    participant Admin
    participant Proxy
    participant V1 as Implementation V1
    participant V2 as Implementation V2
    participant V3 as Implementation V3
    
    Admin->>Proxy: Deploy with V1
    Proxy->>V1: initialize()
    Note over Proxy,V1: Users interact with V1 features
    
    Admin->>Proxy: upgradeToAndCall(V2)
    Proxy->>V2: Point to new implementation
    V2->>V2: initializeV2()
    Note over Proxy,V2: V1 state preserved<br/>V2 features available
    
    Admin->>Proxy: upgradeToAndCall(V3)
    Proxy->>V3: Point to new implementation
    V3->>V3: initializeV3()
    Note over Proxy,V3: V1+V2 state preserved<br/>V3 features available
```

### Storage Layout Strategy

```mermaid
graph LR
    subgraph "V1 Storage Layout"
        V1S1[Slot 0-50: OpenZeppelin Base]
        V1S2[Slot 51: token]
        V1S3[Slot 52: _balances]
        V1S4[Slot 53: _totalDeposits]
        V1S5[Slot 54: _depositFee]
        V1S6[Slot 55-100: __gap 46 slots]
    end
    
    subgraph "V2 Storage Layout"
        V2S1[... V1 Storage ...]
        V2S2[Slot 101: _yieldRate]
        V2S3[Slot 102: _lastClaimTime]
        V2S4[Slot 103: _depositsPaused]
        V2S5[Slot 104-146: __gapV2 43 slots]
    end
    
    subgraph "V3 Storage Layout"
        V3S1[... V2 Storage ...]
        V3S2[Slot 147: _withdrawalDelay]
        V3S3[Slot 148: _withdrawalRequests]
        V3S4[Slot 149-188: __gapV3 40 slots]
    end
    
    V1S6 -.->|reduced by 3| V2S5
    V2S5 -.->|reduced by 3| V3S4
    
    style V1S6 fill:#4CAF50
    style V2S5 fill:#2196F3
    style V3S4 fill:#FF9800
```

## 🚀 Features

### Version 1 (V1)
- ✅ Deposit tokens with configurable fee deduction
- ✅ Withdraw tokens from vault
- ✅ Role-based access control (Admin, Upgrader roles)
- ✅ Storage gaps for future upgrades
- ✅ Initialization security with `_disableInitializers()`

### Version 2 (V2)
- ✅ All V1 features
- ✅ Time-based yield generation (non-compounding)
- ✅ Configurable annual yield rate
- ✅ Yield claiming mechanism
- ✅ Pause/unpause deposits functionality
- ✅ Pauser role for deposit control

### Version 3 (V3)
- ✅ All V1 + V2 features
- ✅ Two-step withdrawal process with time delay
- ✅ Configurable withdrawal delay period
- ✅ Emergency withdrawal bypassing delay
- ✅ Single pending withdrawal per user

## 📋 Prerequisites

- Node.js >= 16.0.0
- npm or yarn
- Git

## 🔧 Installation

```bash
# Clone the repository
git clone <your-repo-url>
cd project

# Install dependencies
npm install
```

## 🛠️ Compilation

```bash
# Compile all contracts
npm run compile

# Clean and recompile
npm run clean && npm run compile
```

## 🧪 Testing

The project includes comprehensive test suites covering all functionality and edge cases:

```bash
# Run all tests
npm test

# Run specific test suites
npm run test:v1              # V1 functionality tests
npm run test:upgrade-v2      # V1 to V2 upgrade tests
npm run test:upgrade-v3      # V2 to V3 upgrade tests
npm run test:security        # Security tests

# Run with gas reporting
REPORT_GAS=true npm test

# Run with coverage
npm run coverage
```

### Test Coverage

- **TokenVaultV1.test.js**: Tests initialization, deposits, withdrawals, fees, and access control
- **upgrade-v1-to-v2.test.js**: Tests state preservation, yield generation, and pause functionality
- **upgrade-v2-to-v3.test.js**: Tests withdrawal delay mechanism and emergency withdrawals
- **security.test.js**: Tests initialization security, upgrade authorization, storage layout, and access control

## 📦 Deployment

### Deploy V1

```bash
npm run deploy:v1
```

This will:
1. Deploy MockERC20 token for testing
2. Deploy TokenVaultV1 as UUPS proxy
3. Initialize with admin, token, and deposit fee
4. Save deployment info to `deployment-v1.json`

### Upgrade to V2

```bash
npm run upgrade:v2
```

This will:
1. Load V1 deployment info
2. Upgrade proxy to TokenVaultV2 implementation
3. Initialize V2 features (yield rate, pauser role)
4. Verify state preservation
5. Save updated info to `deployment-v2.json`

### Upgrade to V3

```bash
npm run upgrade:v3
```

This will:
1. Load V2 deployment info
2. Upgrade proxy to TokenVaultV3 implementation
3. Initialize V3 features (withdrawal delay)
4. Verify complete state preservation
5. Save updated info to `deployment-v3.json`

## 🔐 Security Features

### Initialization Security
- Implementation contracts use `_disableInitializers()` in constructor
- Prevents direct initialization of implementation contracts
- Uses `initializer` and `reinitializer` modifiers to prevent reinitialization

### Storage Layout Management
- Strict storage layout preservation across versions
- Storage gaps properly sized and adjusted for each version
- V1: 46 slots gap
- V2: 43 slots gap (reduced by 3 for new variables)
- V3: 40 slots gap (reduced by 3 for new variables)

### Access Control
- Role-based permissions using OpenZeppelin's AccessControl
- `DEFAULT_ADMIN_ROLE`: Can manage roles and settings
- `UPGRADER_ROLE`: Can perform contract upgrades
- `PAUSER_ROLE`: Can pause/unpause deposits (V2+)

### Upgrade Authorization
- Only addresses with `UPGRADER_ROLE` can upgrade contracts
- Upgrade authorization enforced in `_authorizeUpgrade` function
- Recommended: Use timelock or multi-sig for production upgrades

## 📊 Contract Functions

### V1 Functions

```solidity
function initialize(address _token, address _admin, uint256 _depositFee) external
function deposit(uint256 amount) external
function withdraw(uint256 amount) external
function balanceOf(address user) external view returns (uint256)
function totalDeposits() external view returns (uint256)
function getDepositFee() external view returns (uint256)
function getImplementationVersion() external pure returns (string memory)
```

### V2 Additional Functions

```solidity
function setYieldRate(uint256 _yieldRate) external
function getYieldRate() external view returns (uint256)
function claimYield() external returns (uint256)
function getUserYield(address user) external view returns (uint256)
function pauseDeposits() external
function unpauseDeposits() external
function isDepositsPaused() external view returns (bool)
```

### V3 Additional Functions

```solidity
function setWithdrawalDelay(uint256 _delaySeconds) external
function getWithdrawalDelay() external view returns (uint256)
function requestWithdrawal(uint256 amount) external
function executeWithdrawal() external returns (uint256)
function getWithdrawalRequest(address user) external view returns (uint256 amount, uint256 requestTime)
function emergencyWithdraw() external returns (uint256)
```

## 💡 Usage Examples

### Depositing Tokens (V1+)

```javascript
// Approve vault to spend tokens
await token.approve(vaultAddress, amount);

// Deposit tokens (fee will be deducted)
await vault.deposit(ethers.parseEther("1000"));
// With 5% fee, user receives 950 tokens credit
```

### Claiming Yield (V2+)

```javascript
// Check available yield
const yield = await vault.getUserYield(userAddress);

// Claim yield
await vault.claimYield();
```

### Withdrawal with Delay (V3)

```javascript
// Step 1: Request withdrawal
await vault.requestWithdrawal(ethers.parseEther("500"));

// Step 2: Wait for delay period (e.g., 24 hours)
// ...

// Step 3: Execute withdrawal
await vault.executeWithdrawal();
```

### Emergency Withdrawal (V3)

```javascript
// Withdraw entire balance immediately
await vault.emergencyWithdraw();
```

## 🗂️ Project Structure

```
project/
├── contracts/
│   ├── TokenVaultV1.sol          # V1 implementation
│   ├── TokenVaultV2.sol          # V2 implementation
│   ├── TokenVaultV3.sol          # V3 implementation
│   └── mocks/
│       └── MockERC20.sol         # Test token
├── test/
│   ├── TokenVaultV1.test.js      # V1 tests
│   ├── upgrade-v1-to-v2.test.js  # V1→V2 upgrade tests
│   ├── upgrade-v2-to-v3.test.js  # V2→V3 upgrade tests
│   └── security.test.js          # Security tests
├── scripts/
│   ├── deploy-v1.js              # V1 deployment
│   ├── upgrade-to-v2.js          # V2 upgrade
│   └── upgrade-to-v3.js          # V3 upgrade
├── hardhat.config.js             # Hardhat configuration
├── package.json                  # Dependencies
└── README.md                     # This file
```

## 🔬 Storage Layout

### V1 Storage Layout
```
Slot 0-50: OpenZeppelin upgradeable contracts
Slot 51: token (IERC20Upgradeable)
Slot 52: _balances (mapping)
Slot 53: _totalDeposits
Slot 54: _depositFee
Slot 55-100: __gap (46 slots)
```

### V2 Storage Layout (Inherits V1)
```
... (V1 storage)
Slot 101: _yieldRate
Slot 102: _lastClaimTime (mapping)
Slot 103: _depositsPaused
Slot 104-146: __gapV2 (43 slots)
```

### V3 Storage Layout (Inherits V2)
```
... (V2 storage)
Slot 147: _withdrawalDelay
Slot 148: _withdrawalRequests (mapping)
Slot 149-188: __gapV3 (40 slots)
```

## ⚠️ Important Notes

### For Production Use

1. **Multi-sig or Timelock**: Assign `UPGRADER_ROLE` to a multi-sig wallet or timelock contract
2. **Audit**: Get professional security audit before mainnet deployment
3. **Testing**: Thoroughly test on testnets before mainnet
4. **Emergency Procedures**: Have clear procedures for emergency upgrades
5. **Monitoring**: Implement event monitoring and alerting

### Known Limitations

- V3 disables direct `withdraw()` function in favor of two-step withdrawal
- Emergency withdrawal bypasses delay (consider implications)
- Yield does not compound automatically
- Single pending withdrawal per user in V3

## 📝 License

MIT

## 🤝 Contributing

Contributions are welcome! Please ensure:
- All tests pass
- Code follows Solidity style guide
- Security best practices are maintained
- Storage layout compatibility is preserved

## 📚 Resources

- [OpenZeppelin Upgradeable Contracts](https://docs.openzeppelin.com/contracts/4.x/upgradeable)
- [UUPS Proxy Pattern](https://eips.ethereum.org/EIPS/eip-1822)
- [Hardhat Documentation](https://hardhat.org/docs)
- [Solidity Documentation](https://docs.soliditylang.org/)

## 🏆 Acknowledgments

Built with:
- OpenZeppelin Contracts Upgradeable
- Hardhat
- Ethers.js
- Chai

---

**⚡ Production-Ready | 🔒 Security-Focused | 🚀 Fully Tested**
