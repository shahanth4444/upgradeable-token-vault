const { ethers, upgrades } = require("hardhat");

async function main() {
    console.log("Upgrading TokenVault V2 to V3...");

    const [deployer] = await ethers.getSigners();
    console.log("Upgrading with account:", deployer.address);

    // Load deployment info
    const fs = require("fs");
    let deploymentInfo;

    try {
        deploymentInfo = JSON.parse(fs.readFileSync("deployment-v2.json", "utf8"));
    } catch (error) {
        console.error("❌ Error: deployment-v2.json not found. Please run upgrade-to-v2.js first.");
        process.exit(1);
    }

    const proxyAddress = deploymentInfo.proxyAddress;
    console.log("Proxy address:", proxyAddress);

    // Get current implementation version
    console.log("\n1. Checking current version...");
    const TokenVaultV2 = await ethers.getContractFactory("TokenVaultV2");
    const currentVault = TokenVaultV2.attach(proxyAddress);
    const currentVersion = await currentVault.getImplementationVersion();
    console.log("Current version:", currentVersion);

    // Upgrade to V3
    console.log("\n2. Upgrading to TokenVaultV3...");
    const TokenVaultV3 = await ethers.getContractFactory("TokenVaultV3");

    const upgradedVault = await upgrades.upgradeProxy(proxyAddress, TokenVaultV3);
    await upgradedVault.waitForDeployment();

    console.log("✅ Proxy upgraded to V3");

    // Initialize V3
    console.log("\n3. Initializing V3 features...");
    const WITHDRAWAL_DELAY = 24 * 60 * 60; // 24 hours in seconds

    const tx = await upgradedVault.initializeV3(WITHDRAWAL_DELAY);
    await tx.wait();

    console.log("✅ V3 initialized");
    console.log("Withdrawal delay:", WITHDRAWAL_DELAY, "seconds (24 hours)");

    // Verify upgrade
    console.log("\n4. Verifying upgrade...");
    const newVersion = await upgradedVault.getImplementationVersion();
    const withdrawalDelay = await upgradedVault.getWithdrawalDelay();

    console.log("New version:", newVersion);
    console.log("Withdrawal delay:", withdrawalDelay.toString(), "seconds");

    // Verify state preservation from V1 and V2
    const totalDeposits = await upgradedVault.totalDeposits();
    const depositFee = await upgradedVault.getDepositFee();
    const token = await upgradedVault.token();
    const yieldRate = await upgradedVault.getYieldRate();
    const isPaused = await upgradedVault.isDepositsPaused();

    console.log("\n5. State preservation check:");
    console.log("Total deposits:", totalDeposits.toString());
    console.log("Deposit fee:", depositFee.toString());
    console.log("Token address:", token);
    console.log("Yield rate:", yieldRate.toString());
    console.log("Deposits paused:", isPaused);

    // Check all roles are preserved
    const DEFAULT_ADMIN_ROLE = ethers.ZeroHash;
    const UPGRADER_ROLE = ethers.keccak256(ethers.toUtf8Bytes("UPGRADER_ROLE"));
    const PAUSER_ROLE = ethers.keccak256(ethers.toUtf8Bytes("PAUSER_ROLE"));

    const hasAdminRole = await upgradedVault.hasRole(DEFAULT_ADMIN_ROLE, deploymentInfo.admin);
    const hasUpgraderRole = await upgradedVault.hasRole(UPGRADER_ROLE, deploymentInfo.admin);
    const hasPauserRole = await upgradedVault.hasRole(PAUSER_ROLE, deploymentInfo.pauser);

    console.log("\n6. Role preservation check:");
    console.log("Admin has DEFAULT_ADMIN_ROLE:", hasAdminRole);
    console.log("Admin has UPGRADER_ROLE:", hasUpgraderRole);
    console.log("Pauser has PAUSER_ROLE:", hasPauserRole);

    console.log("\n✅ TokenVaultV3 upgrade complete!");

    // Update deployment info
    deploymentInfo.version = "v3.0.0";
    deploymentInfo.withdrawalDelay = WITHDRAWAL_DELAY;
    deploymentInfo.upgradedToV3At = new Date().toISOString();

    fs.writeFileSync(
        "deployment-v3.json",
        JSON.stringify(deploymentInfo, null, 2)
    );
    console.log("\n📝 Deployment info saved to deployment-v3.json");

    console.log("\n📋 Upgrade Summary:");
    console.log("===================");
    console.log("Proxy Address:", proxyAddress);
    console.log("Version:", newVersion);
    console.log("Withdrawal Delay:", withdrawalDelay.toString(), "seconds");
    console.log("Total Deposits:", totalDeposits.toString());
    console.log("Yield Rate:", yieldRate.toString(), "basis points");
}

main()
    .then(() => process.exit(0))
    .catch((error) => {
        console.error(error);
        process.exit(1);
    });
