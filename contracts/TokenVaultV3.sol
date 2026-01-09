// SPDX-License-Identifier: MIT
pragma solidity ^0.8.22;

import "./TokenVaultV2.sol";

/**
 * @title TokenVaultV3
 * @dev Version 3 of the TokenVault - Adds withdrawal delay and emergency withdrawal
 * @notice Inherits from V2 and adds time-locked withdrawal mechanism
 */
contract TokenVaultV3 is TokenVaultV2 {
    /// @dev Withdrawal delay in seconds
    uint256 private _withdrawalDelay;

    /// @dev Struct to store withdrawal request details
    struct WithdrawalRequest {
        uint256 amount;
        uint256 requestTime;
    }

    /// @dev Mapping of user addresses to their pending withdrawal requests
    mapping(address => WithdrawalRequest) private _withdrawalRequests;

    /// @dev Storage gap reduced from 43 to 40 (1 uint256 + 1 mapping of struct = ~3 slots)
    uint256[40] private __gapV3;

    /// @dev Events for V3 operations
    event WithdrawalDelaySet(uint256 oldDelay, uint256 newDelay);
    event WithdrawalRequested(address indexed user, uint256 amount, uint256 executeTime);
    event WithdrawalExecuted(address indexed user, uint256 amount);
    event EmergencyWithdrawal(address indexed user, uint256 amount);

    /// @custom:oz-upgrades-unsafe-allow constructor
    constructor() {
        _disableInitializers();
    }

    /**
     * @dev Reinitializer for V3 upgrade
     * @param initialWithdrawalDelay Initial withdrawal delay in seconds
     */
    function initializeV3(uint256 initialWithdrawalDelay) external reinitializer(3) {
        require(initialWithdrawalDelay > 0, "TokenVault: delay must be greater than 0");
        _withdrawalDelay = initialWithdrawalDelay;
        emit WithdrawalDelaySet(0, initialWithdrawalDelay);
    }

    /**
     * @dev Sets the withdrawal delay
     * @param _delaySeconds New withdrawal delay in seconds
     */
    function setWithdrawalDelay(uint256 _delaySeconds) external onlyRole(DEFAULT_ADMIN_ROLE) {
        require(_delaySeconds > 0, "TokenVault: delay must be greater than 0");
        uint256 oldDelay = _withdrawalDelay;
        _withdrawalDelay = _delaySeconds;
        emit WithdrawalDelaySet(oldDelay, _delaySeconds);
    }

    /**
     * @dev Returns the current withdrawal delay
     * @return Withdrawal delay in seconds
     */
    function getWithdrawalDelay() external view returns (uint256) {
        return _withdrawalDelay;
    }

    /**
     * @dev Requests a withdrawal (first step of two-step withdrawal)
     * @param amount Amount to withdraw
     * @notice Cancels any previous pending withdrawal request
     */
    function requestWithdrawal(uint256 amount) external {
        require(amount > 0, "TokenVault: amount must be greater than 0");
        require(_balances[msg.sender] >= amount, "TokenVault: insufficient balance");

        _withdrawalRequests[msg.sender] = WithdrawalRequest({
            amount: amount,
            requestTime: block.timestamp
        });

        emit WithdrawalRequested(msg.sender, amount, block.timestamp + _withdrawalDelay);
    }

    /**
     * @dev Executes a pending withdrawal request (second step)
     * @return Amount withdrawn
     */
    function executeWithdrawal() external returns (uint256) {
        WithdrawalRequest memory request = _withdrawalRequests[msg.sender];
        
        require(request.amount > 0, "TokenVault: no pending withdrawal");
        require(request.requestTime > 0, "TokenVault: no pending withdrawal");
        require(
            block.timestamp >= request.requestTime + _withdrawalDelay,
            "TokenVault: withdrawal delay not met"
        );
        require(_balances[msg.sender] >= request.amount, "TokenVault: insufficient balance");

        uint256 amount = request.amount;

        // Clear the withdrawal request
        delete _withdrawalRequests[msg.sender];

        // Execute the withdrawal
        _balances[msg.sender] -= amount;
        _totalDeposits -= amount;

        require(token.transfer(msg.sender, amount), "TokenVault: transfer failed");

        emit WithdrawalExecuted(msg.sender, amount);
        return amount;
    }

    /**
     * @dev Returns the pending withdrawal request for a user
     * @param user Address of the user
     * @return amount Amount requested for withdrawal
     * @return requestTime Timestamp when withdrawal was requested
     */
    function getWithdrawalRequest(address user) external view returns (uint256 amount, uint256 requestTime) {
        WithdrawalRequest memory request = _withdrawalRequests[user];
        return (request.amount, request.requestTime);
    }

    /**
     * @dev Emergency withdrawal bypassing the delay
     * @return Amount withdrawn
     * @notice Withdraws entire balance immediately, cancels pending withdrawal
     */
    function emergencyWithdraw() external returns (uint256) {
        uint256 balance = _balances[msg.sender];
        require(balance > 0, "TokenVault: no balance to withdraw");

        // Clear any pending withdrawal request
        delete _withdrawalRequests[msg.sender];

        // Clear balance
        _balances[msg.sender] = 0;
        _totalDeposits -= balance;

        // Transfer tokens
        require(token.transfer(msg.sender, balance), "TokenVault: transfer failed");

        emit EmergencyWithdrawal(msg.sender, balance);
        return balance;
    }

    /**
     * @dev Override the standard withdraw function to enforce delay mechanism
     * @notice This function is disabled in V3, use requestWithdrawal/executeWithdrawal instead
     */
    function withdraw(uint256) external pure override {
        revert("TokenVault: use requestWithdrawal and executeWithdrawal in V3");
    }

    /**
     * @dev Returns the implementation version
     * @return Version string
     */
    function getImplementationVersion() external pure override returns (string memory) {
        return "v3.0.0";
    }
}
