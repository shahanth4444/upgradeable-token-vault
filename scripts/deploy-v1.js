const { ethers, upgrades } = require("hardhat");

async function main() {
    console.log("Deploying TokenVault V1...");

    const [deployer] = await ethers.getSigners();
    console.log("Deploying contracts with account:", deployer.address);

    // Deploy MockERC20 for testing
    console.log("\n1. Deploying MockERC20...");
    const MockERC20 = await ethers.getContractFactory("MockERC20");
    const mockToken = await MockERC20.deploy("Mock Token", "MTK");
    await mockToken.waitForDeployment();
    const tokenAddress = await mockToken.getAddress();
    console.log("MockERC20 deployed to:", tokenAddress);

    // Deploy TokenVaultV1 as UUPS proxy
    console.log("\n2. Deploying TokenVaultV1 as UUPS proxy...");
    const TokenVaultV1 = await ethers.getContractFactory("TokenVaultV1");

    const DEPOSIT_FEE = 500; // 5%
    const adminAddress = deployer.address;

    const tokenVault = await upgrades.deployProxy(
        TokenVaultV1,
        [tokenAddress, adminAddress, DEPOSIT_FEE],
        {
            initializer: "initialize",
            kind: "uups",
        }
    );
    await tokenVault.waitForDeployment();
    const proxyAddress = await tokenVault.getAddress();

    console.log("TokenVaultV1 Proxy deployed to:", proxyAddress);
    console.log("Admin address:", adminAddress);
    console.log("Deposit fee:", DEPOSIT_FEE, "basis points (5%)");

    // Verify deployment
    console.log("\n3. Verifying deployment...");
    const version = await tokenVault.getImplementationVersion();
    const token = await tokenVault.token();
    const depositFee = await tokenVault.getDepositFee();
    const totalDeposits = await tokenVault.totalDeposits();

    console.log("Implementation version:", version);
    console.log("Token address:", token);
    console.log("Deposit fee:", depositFee.toString());
    console.log("Total deposits:", totalDeposits.toString());

    // Check roles
    const DEFAULT_ADMIN_ROLE = ethers.ZeroHash;
    const UPGRADER_ROLE = ethers.keccak256(ethers.toUtf8Bytes("UPGRADER_ROLE"));

    const hasAdminRole = await tokenVault.hasRole(DEFAULT_ADMIN_ROLE, adminAddress);
    const hasUpgraderRole = await tokenVault.hasRole(UPGRADER_ROLE, adminAddress);

    console.log("\n4. Role verification:");
    console.log("Admin has DEFAULT_ADMIN_ROLE:", hasAdminRole);
    console.log("Admin has UPGRADER_ROLE:", hasUpgraderRole);

    console.log("\n✅ TokenVaultV1 deployment complete!");
    console.log("\nDeployment Summary:");
    console.log("===================");
    console.log("MockERC20:", tokenAddress);
    console.log("TokenVaultV1 Proxy:", proxyAddress);
    console.log("Admin:", adminAddress);

    // Save deployment addresses
    const fs = require("fs");
    const deploymentInfo = {
        network: "hardhat",
        mockToken: tokenAddress,
        proxyAddress: proxyAddress,
        admin: adminAddress,
        version: "v1.0.0",
        depositFee: DEPOSIT_FEE,
        timestamp: new Date().toISOString(),
    };

    fs.writeFileSync(
        "deployment-v1.json",
        JSON.stringify(deploymentInfo, null, 2)
    );
    console.log("\n📝 Deployment info saved to deployment-v1.json");
}

main()
    .then(() => process.exit(0))
    .catch((error) => {
        console.error(error);
        process.exit(1);
    });
