// SPDX-License-Identifier: MIT
pragma solidity ^0.8.22;

import "@openzeppelin/contracts-upgradeable/proxy/utils/Initializable.sol";
import "@openzeppelin/contracts-upgradeable/proxy/utils/UUPSUpgradeable.sol";
import "@openzeppelin/contracts-upgradeable/access/AccessControlUpgradeable.sol";
import "@openzeppelin/contracts/token/ERC20/IERC20.sol";

/**
 * @title TokenVaultV1
 * @dev Version 1 of the TokenVault - Basic deposit/withdrawal with fees
 * @notice This contract implements the UUPS upgradeable pattern
 */
contract TokenVaultV1 is Initializable, UUPSUpgradeable, AccessControlUpgradeable {

    /// @dev Role identifier for addresses that can upgrade the contract
    bytes32 public constant UPGRADER_ROLE = keccak256("UPGRADER_ROLE");

    /// @dev The ERC20 token that this vault accepts
    IERC20 public token;

    /// @dev Mapping of user addresses to their vault balances
    mapping(address => uint256) internal _balances;

    /// @dev Total amount of tokens deposited in the vault (after fees)
    uint256 internal _totalDeposits;

    /// @dev Deposit fee in basis points (e.g., 500 = 5%)
    uint256 internal _depositFee;

    /// @dev Storage gap for future upgrades (50 - 4 used slots = 46)
    uint256[46] private __gap;

    /// @dev Events for tracking vault operations
    event Deposited(address indexed user, uint256 amount, uint256 fee, uint256 netAmount);
    event Withdrawn(address indexed user, uint256 amount);
    event DepositFeeUpdated(uint256 oldFee, uint256 newFee);

    /// @custom:oz-upgrades-unsafe-allow constructor
    constructor() {
        _disableInitializers();
    }

    /**
     * @dev Initializes the vault with token, admin, and deposit fee
     * @param _token Address of the ERC20 token to be vaulted
     * @param _admin Address that will have admin and upgrader roles
     * @param depositFee_ Initial deposit fee in basis points (max 10000 = 100%)
     */
    function initialize(
        address _token,
        address _admin,
        uint256 depositFee_
    ) external initializer {
        require(_token != address(0), "TokenVault: token is zero address");
        require(_admin != address(0), "TokenVault: admin is zero address");
        require(depositFee_ <= 10000, "TokenVault: fee exceeds 100%");

        __UUPSUpgradeable_init();
        __AccessControl_init();

        token = IERC20(_token);
        // solhint-disable-next-line shadowing
        _depositFee = depositFee_;

        _grantRole(DEFAULT_ADMIN_ROLE, _admin);
        _grantRole(UPGRADER_ROLE, _admin);
    }

    /**
     * @dev Deposits tokens into the vault with fee deduction
     * @param amount Amount of tokens to deposit (before fee)
     * @notice Fee is deducted from the deposit amount before crediting user
     */
    function deposit(uint256 amount) external virtual {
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
     * @dev Withdraws tokens from the vault
     * @param amount Amount of tokens to withdraw
     */
    function withdraw(uint256 amount) external virtual {
        require(amount > 0, "TokenVault: amount must be greater than 0");
        require(_balances[msg.sender] >= amount, "TokenVault: insufficient balance");

        _balances[msg.sender] -= amount;
        _totalDeposits -= amount;

        require(token.transfer(msg.sender, amount), "TokenVault: transfer failed");

        emit Withdrawn(msg.sender, amount);
    }

    /**
     * @dev Returns the vault balance of a user
     * @param user Address of the user
     * @return User's vault balance
     */
    function balanceOf(address user) external view returns (uint256) {
        return _balances[user];
    }

    /**
     * @dev Returns the total deposits in the vault
     * @return Total deposits (after fees)
     */
    function totalDeposits() external view returns (uint256) {
        return _totalDeposits;
    }

    /**
     * @dev Returns the current deposit fee
     * @return Deposit fee in basis points
     */
    function getDepositFee() external view returns (uint256) {
        return _depositFee;
    }

    /**
     * @dev Returns the implementation version
     * @return Version string
     */
    function getImplementationVersion() external pure virtual returns (string memory) {
        return "v1.0.0";
    }

    /**
     * @dev Updates the deposit fee (admin only)
     * @param newFee New deposit fee in basis points
     */
    function setDepositFee(uint256 newFee) external onlyRole(DEFAULT_ADMIN_ROLE) {
        require(newFee <= 10000, "TokenVault: fee exceeds 100%");
        uint256 oldFee = _depositFee;
        _depositFee = newFee;
        emit DepositFeeUpdated(oldFee, newFee);
    }

    /**
     * @dev Authorizes an upgrade to a new implementation
     * @param newImplementation Address of the new implementation
     */
    function _authorizeUpgrade(address newImplementation) internal override onlyRole(UPGRADER_ROLE) {}
}
