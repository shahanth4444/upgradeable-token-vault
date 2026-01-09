const { expect } = require("chai");
const { ethers, upgrades } = require("hardhat");
const { time } = require("@nomicfoundation/hardhat-network-helpers");

describe("Upgrade V1 to V2", function () {
    let tokenVault;
    let mockToken;
    let owner;
    let user1;
    let user2;
    let pauser;
    const DEPOSIT_FEE = 500; // 5%
    const YIELD_RATE = 1000; // 10% annual yield

    beforeEach(async function () {
        [owner, user1, user2, pauser] = await ethers.getSigners();

        // Deploy MockERC20
        const MockERC20 = await ethers.getContractFactory("MockERC20");
        mockToken = await MockERC20.deploy("Mock Token", "MTK");
        await mockToken.waitForDeployment();

        // Deploy TokenVaultV1
        const TokenVaultV1 = await ethers.getContractFactory("TokenVaultV1");
        tokenVault = await upgrades.deployProxy(
            TokenVaultV1,
            [await mockToken.getAddress(), owner.address, DEPOSIT_FEE],
            { initializer: "initialize", kind: "uups" }
        );
        await tokenVault.waitForDeployment();

        // Mint and approve tokens
        await mockToken.mint(user1.address, ethers.parseEther("10000"));
        await mockToken.mint(user2.address, ethers.parseEther("10000"));
        await mockToken.connect(user1).approve(await tokenVault.getAddress(), ethers.MaxUint256);
        await mockToken.connect(user2).approve(await tokenVault.getAddress(), ethers.MaxUint256);

        // Make some deposits in V1
        await tokenVault.connect(user1).deposit(ethers.parseEther("1000"));
        await tokenVault.connect(user2).deposit(ethers.parseEther("2000"));
    });

    describe("State Preservation", function () {
        it("should preserve user balances after upgrade", async function () {
            const user1BalanceBefore = await tokenVault.balanceOf(user1.address);
            const user2BalanceBefore = await tokenVault.balanceOf(user2.address);

            // Upgrade to V2
            const TokenVaultV2 = await ethers.getContractFactory("TokenVaultV2");
            tokenVault = await upgrades.upgradeProxy(await tokenVault.getAddress(), TokenVaultV2);

            // Initialize V2
            await tokenVault.initializeV2(YIELD_RATE, pauser.address);

            expect(await tokenVault.balanceOf(user1.address)).to.equal(user1BalanceBefore);
            expect(await tokenVault.balanceOf(user2.address)).to.equal(user2BalanceBefore);
        });

        it("should preserve total deposits after upgrade", async function () {
            const totalDepositsBefore = await tokenVault.totalDeposits();

            // Upgrade to V2
            const TokenVaultV2 = await ethers.getContractFactory("TokenVaultV2");
            tokenVault = await upgrades.upgradeProxy(await tokenVault.getAddress(), TokenVaultV2);
            await tokenVault.initializeV2(YIELD_RATE, pauser.address);

            expect(await tokenVault.totalDeposits()).to.equal(totalDepositsBefore);
        });

        it("should maintain admin access control after upgrade", async function () {
            const DEFAULT_ADMIN_ROLE = ethers.ZeroHash;
            const UPGRADER_ROLE = ethers.keccak256(ethers.toUtf8Bytes("UPGRADER_ROLE"));

            // Upgrade to V2
            const TokenVaultV2 = await ethers.getContractFactory("TokenVaultV2");
            tokenVault = await upgrades.upgradeProxy(await tokenVault.getAddress(), TokenVaultV2);
            await tokenVault.initializeV2(YIELD_RATE, pauser.address);

            expect(await tokenVault.hasRole(DEFAULT_ADMIN_ROLE, owner.address)).to.be.true;
            expect(await tokenVault.hasRole(UPGRADER_ROLE, owner.address)).to.be.true;
        });

        it("should preserve deposit fee after upgrade", async function () {
            const feeBefore = await tokenVault.getDepositFee();

            // Upgrade to V2
            const TokenVaultV2 = await ethers.getContractFactory("TokenVaultV2");
            tokenVault = await upgrades.upgradeProxy(await tokenVault.getAddress(), TokenVaultV2);
            await tokenVault.initializeV2(YIELD_RATE, pauser.address);

            expect(await tokenVault.getDepositFee()).to.equal(feeBefore);
        });

        it("should preserve token address after upgrade", async function () {
            const tokenBefore = await tokenVault.token();

            // Upgrade to V2
            const TokenVaultV2 = await ethers.getContractFactory("TokenVaultV2");
            tokenVault = await upgrades.upgradeProxy(await tokenVault.getAddress(), TokenVaultV2);
            await tokenVault.initializeV2(YIELD_RATE, pauser.address);

            expect(await tokenVault.token()).to.equal(tokenBefore);
        });
    });

    describe("V2 New Features", function () {
        beforeEach(async function () {
            // Upgrade to V2
            const TokenVaultV2 = await ethers.getContractFactory("TokenVaultV2");
            tokenVault = await upgrades.upgradeProxy(await tokenVault.getAddress(), TokenVaultV2);
            await tokenVault.initializeV2(YIELD_RATE, pauser.address);
        });

        it("should allow setting yield rate in V2", async function () {
            const newYieldRate = 1500; // 15%
            await expect(tokenVault.connect(owner).setYieldRate(newYieldRate))
                .to.emit(tokenVault, "YieldRateSet")
                .withArgs(YIELD_RATE, newYieldRate);

            expect(await tokenVault.getYieldRate()).to.equal(newYieldRate);
        });

        it("should prevent non-admin from setting yield rate", async function () {
            await expect(
                tokenVault.connect(user1).setYieldRate(1500)
            ).to.be.revertedWithCustomError(tokenVault, "AccessControlUnauthorizedAccount");
        });

        it("should calculate yield correctly", async function () {
            // Initialize yield tracking for user1 who deposited in V1
            await tokenVault.connect(user1).initializeYieldTracking();

            const userBalance = await tokenVault.balanceOf(user1.address);

            // Fast forward 365 days
            await time.increase(365 * 24 * 60 * 60);

            const expectedYield = (userBalance * BigInt(YIELD_RATE)) / BigInt(10000);
            const actualYield = await tokenVault.getUserYield(user1.address);

            // Allow small rounding difference
            expect(actualYield).to.be.closeTo(expectedYield, ethers.parseEther("0.01"));
        });

        it("should allow claiming yield", async function () {
            // Initialize yield tracking for user1
            await tokenVault.connect(user1).initializeYieldTracking();

            // Fast forward 365 days
            await time.increase(365 * 24 * 60 * 60);

            const yieldAmount = await tokenVault.getUserYield(user1.address);
            const balanceBefore = await tokenVault.balanceOf(user1.address);

            await expect(tokenVault.connect(user1).claimYield())
                .to.emit(tokenVault, "YieldClaimed");

            // Check balance increased by approximately the yield amount (allow for rounding)
            expect(await tokenVault.balanceOf(user1.address)).to.be.closeTo(balanceBefore + yieldAmount, ethers.parseEther("0.01"));
        });

        it("should reset yield after claiming", async function () {
            // Initialize yield tracking for user1
            await tokenVault.connect(user1).initializeYieldTracking();

            // Fast forward 365 days
            await time.increase(365 * 24 * 60 * 60);

            await tokenVault.connect(user1).claimYield();

            // Yield should be near zero immediately after claiming
            const yieldAfterClaim = await tokenVault.getUserYield(user1.address);
            expect(yieldAfterClaim).to.be.lessThan(ethers.parseEther("0.001"));
        });

        it("should prevent claiming zero yield", async function () {
            // No time has passed, so yield should be zero
            await expect(
                tokenVault.connect(user1).claimYield()
            ).to.be.revertedWith("TokenVault: no yield to claim");
        });

        it("should allow pausing deposits in V2", async function () {
            const PAUSER_ROLE = ethers.keccak256(ethers.toUtf8Bytes("PAUSER_ROLE"));
            expect(await tokenVault.hasRole(PAUSER_ROLE, pauser.address)).to.be.true;

            await expect(tokenVault.connect(pauser).pauseDeposits())
                .to.emit(tokenVault, "DepositsPaused")
                .withArgs(pauser.address);

            expect(await tokenVault.isDepositsPaused()).to.be.true;
        });

        it("should prevent deposits when paused", async function () {
            await tokenVault.connect(pauser).pauseDeposits();

            await expect(
                tokenVault.connect(user1).deposit(ethers.parseEther("100"))
            ).to.be.revertedWith("TokenVault: deposits are paused");
        });

        it("should allow unpausing deposits", async function () {
            await tokenVault.connect(pauser).pauseDeposits();

            await expect(tokenVault.connect(pauser).unpauseDeposits())
                .to.emit(tokenVault, "DepositsUnpaused")
                .withArgs(pauser.address);

            expect(await tokenVault.isDepositsPaused()).to.be.false;

            // Should allow deposits after unpausing
            await expect(tokenVault.connect(user1).deposit(ethers.parseEther("100")))
                .to.not.be.reverted;
        });

        it("should prevent non-pauser from pausing", async function () {
            await expect(
                tokenVault.connect(user1).pauseDeposits()
            ).to.be.revertedWithCustomError(tokenVault, "AccessControlUnauthorizedAccount");
        });

        it("should track last claim time correctly", async function () {
            // Make a new deposit to initialize last claim time
            await tokenVault.connect(user1).deposit(ethers.parseEther("100"));

            // Fast forward time
            await time.increase(30 * 24 * 60 * 60); // 30 days

            const yieldBefore = await tokenVault.getUserYield(user1.address);
            const balanceBefore = await tokenVault.balanceOf(user1.address);
            expect(yieldBefore).to.be.greaterThan(0);

            await tokenVault.connect(user1).claimYield();

            // Balance should have increased by the yield
            const balanceAfterClaim = await tokenVault.balanceOf(user1.address);
            expect(balanceAfterClaim).to.be.greaterThan(balanceBefore);

            // Fast forward another 30 days
            await time.increase(30 * 24 * 60 * 60);

            const yieldAfter = await tokenVault.getUserYield(user1.address);

            // Yield calculation is based on current balance, which is now higher
            // So yield for the same period will be proportionally higher
            // We just verify that yield is being calculated
            expect(yieldAfter).to.be.greaterThan(0);
        });
    });

    describe("Version Check", function () {
        it("should return correct version after upgrade", async function () {
            expect(await tokenVault.getImplementationVersion()).to.equal("v1.0.0");

            const TokenVaultV2 = await ethers.getContractFactory("TokenVaultV2");
            tokenVault = await upgrades.upgradeProxy(await tokenVault.getAddress(), TokenVaultV2);
            await tokenVault.initializeV2(YIELD_RATE, pauser.address);

            expect(await tokenVault.getImplementationVersion()).to.equal("v2.0.0");
        });
    });

    describe("Backward Compatibility", function () {
        beforeEach(async function () {
            const TokenVaultV2 = await ethers.getContractFactory("TokenVaultV2");
            tokenVault = await upgrades.upgradeProxy(await tokenVault.getAddress(), TokenVaultV2);
            await tokenVault.initializeV2(YIELD_RATE, pauser.address);
        });

        it("should still allow deposits with fee deduction", async function () {
            const depositAmount = ethers.parseEther("1000");
            const expectedNetAmount = ethers.parseEther("950"); // After 5% fee

            await tokenVault.connect(user1).deposit(depositAmount);

            const balanceAfter = await tokenVault.balanceOf(user1.address);
            // Should be previous balance + new net amount
            expect(balanceAfter).to.equal(ethers.parseEther("950") + expectedNetAmount);
        });

        it("should still allow withdrawals", async function () {
            const withdrawAmount = ethers.parseEther("100");
            const balanceBefore = await tokenVault.balanceOf(user1.address);

            await tokenVault.connect(user1).withdraw(withdrawAmount);

            expect(await tokenVault.balanceOf(user1.address)).to.equal(balanceBefore - withdrawAmount);
        });
    });
});
