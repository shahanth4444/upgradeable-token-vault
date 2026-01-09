// SPDX-License-Identifier: MIT
pragma solidity ^0.8.22;

import "./TokenVaultV1.sol";

/**
 * @title TokenVaultV2
 * @dev Version 2 of the TokenVault - Adds yield generation and pause functionality
 * @notice Inherits from V1 and adds yield mechanism with time-based calculation
 */
contract TokenVaultV2 is TokenVaultV1 {
    /// @dev Role identifier for addresses that can pause deposits
    bytes32 public constant PAUSER_ROLE = keccak256("PAUSER_ROLE");

    /// @dev Annual yield rate in basis points (e.g., 500 = 5% annual yield)
    uint256 private _yieldRate;

    /// @dev Mapping of user addresses to their last yield claim timestamp
    mapping(address => uint256) private _lastClaimTime;

    /// @dev Flag indicating whether deposits are paused
    bool private _depositsPaused;

    /// @dev Storage gap reduced from 46 to 43 (3 new variables added)
    uint256[43] private __gapV2;

    /// @dev Events for V2 operations
    event YieldRateSet(uint256 oldRate, uint256 newRate);
    event YieldClaimed(address indexed user, uint256 amount);
    event DepositsPaused(address indexed pauser);
    event DepositsUnpaused(address indexed unpauser);

    /// @custom:oz-upgrades-unsafe-allow constructor
    constructor() {
        _disableInitializers();
    }

    /**
     * @dev Reinitializer for V2 upgrade
     * @param initialYieldRate Initial yield rate in basis points
     * @param pauser Address that will have pauser role
     */
    function initializeV2(uint256 initialYieldRate, address pauser) external reinitializer(2) {
        require(initialYieldRate <= 10000, "TokenVault: yield rate exceeds 100%");
        require(pauser != address(0), "TokenVault: pauser is zero address");

        _yieldRate = initialYieldRate;
        _grantRole(PAUSER_ROLE, pauser);

        emit YieldRateSet(0, initialYieldRate);
    }

    /**
     * @dev Deposits tokens into the vault with fee deduction (V2 with pause check)
     * @param amount Amount of tokens to deposit (before fee)
     */
    function deposit(uint256 amount) external virtual override {
        require(!_depositsPaused, "TokenVault: deposits are paused");
        
        // Initialize last claim time on first deposit
        if (_lastClaimTime[msg.sender] == 0) {
            _lastClaimTime[msg.sender] = block.timestamp;
        }

        // Call parent deposit logic
        require(amount > 0, "TokenVault: amount must be greater than 0");

        uint256 fee = (amount * _depositFee) / 10000;
        uint256 netAmount = amount - fee;

        require(netAmount > 0, "TokenVault: net amount must be greater than 0");

        _balances[msg.sender] += netAmount;
        _totalDeposits += netAmount;

        require(token.transferFrom(msg.sender, address(this), amount), "TokenVault: transfer failed");

        emit Deposited(msg.sender, amount, fee, netAmount);
    }

    /**
     * @dev Sets the annual yield rate
     * @param newYieldRate New yield rate in basis points
     */
    function setYieldRate(uint256 newYieldRate) external onlyRole(DEFAULT_ADMIN_ROLE) {
        require(newYieldRate <= 10000, "TokenVault: yield rate exceeds 100%");
        uint256 oldRate = _yieldRate;
        _yieldRate = newYieldRate;
        emit YieldRateSet(oldRate, newYieldRate);
    }

    /**
     * @dev Returns the current yield rate
     * @return Yield rate in basis points
     */
    function getYieldRate() external view returns (uint256) {
        return _yieldRate;
    }

    /**
     * @dev Claims accumulated yield for the caller
     * @return Amount of yield claimed
     */
    function claimYield() external returns (uint256) {
        uint256 yield = getUserYield(msg.sender);
        require(yield > 0, "TokenVault: no yield to claim");

        _lastClaimTime[msg.sender] = block.timestamp;
        
        // Yield is added to user's balance
        _balances[msg.sender] += yield;
        _totalDeposits += yield;

        emit YieldClaimed(msg.sender, yield);
        return yield;
    }

    /**
     * @dev Calculates the current yield for a user
     * @param user Address of the user
     * @return Calculated yield amount
     */
    function getUserYield(address user) public view returns (uint256) {
        uint256 userBalance = _balances[user];
        if (userBalance == 0) {
            return 0;
        }

        // If user deposited before V2 upgrade, they won't have a lastClaimTime
        // In this case, we can't calculate yield accurately, so return 0
        // They need to make a deposit or manually set their claim time
        if (_lastClaimTime[user] == 0) {
            return 0;
        }

        uint256 timeElapsed = block.timestamp - _lastClaimTime[user];
        
        // Yield = (balance * yieldRate * timeElapsed) / (365 days * 10000)
        uint256 yield = (userBalance * _yieldRate * timeElapsed) / (365 days * 10000);
        
        return yield;
    }

    /**
     * @dev Initializes yield tracking for a user (for users who deposited before V2)
     * @notice This allows users who deposited in V1 to start earning yield
     */
    function initializeYieldTracking() external {
        require(_balances[msg.sender] > 0, "TokenVault: no balance");
        require(_lastClaimTime[msg.sender] == 0, "TokenVault: already initialized");
        _lastClaimTime[msg.sender] = block.timestamp;
    }

    /**
     * @dev Pauses deposits
     */
    function pauseDeposits() external onlyRole(PAUSER_ROLE) {
        require(!_depositsPaused, "TokenVault: deposits already paused");
        _depositsPaused = true;
        emit DepositsPaused(msg.sender);
    }

    /**
     * @dev Unpauses deposits
     */
    function unpauseDeposits() external onlyRole(PAUSER_ROLE) {
        require(_depositsPaused, "TokenVault: deposits not paused");
        _depositsPaused = false;
        emit DepositsUnpaused(msg.sender);
    }

    /**
     * @dev Returns whether deposits are paused
     * @return True if deposits are paused
     */
    function isDepositsPaused() external view returns (bool) {
        return _depositsPaused;
    }

    /**
     * @dev Returns the implementation version
     * @return Version string
     */
    function getImplementationVersion() external pure virtual override returns (string memory) {
        return "v2.0.0";
    }
}
