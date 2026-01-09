const { ethers, upgrades } = require("hardhat");

async function main() {
    console.log("Upgrading TokenVault V1 to V2...");

    const [deployer] = await ethers.getSigners();
    console.log("Upgrading with account:", deployer.address);

    // Load deployment info
    const fs = require("fs");
    let deploymentInfo;

    try {
        deploymentInfo = JSON.parse(fs.readFileSync("deployment-v1.json", "utf8"));
    } catch (error) {
        console.error("❌ Error: deployment-v1.json not found. Please run deploy-v1.js first.");
        process.exit(1);
    }

    const proxyAddress = deploymentInfo.proxyAddress;
    console.log("Proxy address:", proxyAddress);

    // Get current implementation version
    console.log("\n1. Checking current version...");
    const TokenVaultV1 = await ethers.getContractFactory("TokenVaultV1");
    const currentVault = TokenVaultV1.attach(proxyAddress);
    const currentVersion = await currentVault.getImplementationVersion();
    console.log("Current version:", currentVersion);

    // Upgrade to V2
    console.log("\n2. Upgrading to TokenVaultV2...");
    const TokenVaultV2 = await ethers.getContractFactory("TokenVaultV2");

    const upgradedVault = await upgrades.upgradeProxy(proxyAddress, TokenVaultV2);
    await upgradedVault.waitForDeployment();

    console.log("✅ Proxy upgraded to V2");

    // Initialize V2
    console.log("\n3. Initializing V2 features...");
    const YIELD_RATE = 1000; // 10% annual yield
    const pauserAddress = deployer.address; // In production, use a dedicated pauser

    const tx = await upgradedVault.initializeV2(YIELD_RATE, pauserAddress);
    await tx.wait();

    console.log("✅ V2 initialized");
    console.log("Yield rate:", YIELD_RATE, "basis points (10%)");
    console.log("Pauser address:", pauserAddress);

    // Verify upgrade
    console.log("\n4. Verifying upgrade...");
    const newVersion = await upgradedVault.getImplementationVersion();
    const yieldRate = await upgradedVault.getYieldRate();
    const isPaused = await upgradedVault.isDepositsPaused();

    console.log("New version:", newVersion);
    console.log("Yield rate:", yieldRate.toString());
    console.log("Deposits paused:", isPaused);

    // Verify state preservation
    const totalDeposits = await upgradedVault.totalDeposits();
    const depositFee = await upgradedVault.getDepositFee();
    const token = await upgradedVault.token();

    console.log("\n5. State preservation check:");
    console.log("Total deposits:", totalDeposits.toString());
    console.log("Deposit fee:", depositFee.toString());
    console.log("Token address:", token);

    // Check roles
    const PAUSER_ROLE = ethers.keccak256(ethers.toUtf8Bytes("PAUSER_ROLE"));
    const hasPauserRole = await upgradedVault.hasRole(PAUSER_ROLE, pauserAddress);
    console.log("\n6. New role verification:");
    console.log("Pauser has PAUSER_ROLE:", hasPauserRole);

    console.log("\n✅ TokenVaultV2 upgrade complete!");

    // Update deployment info
    deploymentInfo.version = "v2.0.0";
    deploymentInfo.yieldRate = YIELD_RATE;
    deploymentInfo.pauser = pauserAddress;
    deploymentInfo.upgradedAt = new Date().toISOString();

    fs.writeFileSync(
        "deployment-v2.json",
        JSON.stringify(deploymentInfo, null, 2)
    );
    console.log("\n📝 Deployment info saved to deployment-v2.json");
}

main()
    .then(() => process.exit(0))
    .catch((error) => {
        console.error(error);
        process.exit(1);
    });
