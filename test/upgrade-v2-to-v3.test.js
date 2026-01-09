const { expect } = require("chai");
const { ethers, upgrades } = require("hardhat");
const { time } = require("@nomicfoundation/hardhat-network-helpers");

describe("Upgrade V2 to V3", function () {
    let tokenVault;
    let mockToken;
    let owner;
    let user1;
    let user2;
    let pauser;
    const DEPOSIT_FEE = 500; // 5%
    const YIELD_RATE = 1000; // 10% annual yield
    const WITHDRAWAL_DELAY = 24 * 60 * 60; // 24 hours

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

        // Make deposits in V1
        await tokenVault.connect(user1).deposit(ethers.parseEther("1000"));
        await tokenVault.connect(user2).deposit(ethers.parseEther("2000"));

        // Upgrade to V2
        const TokenVaultV2 = await ethers.getContractFactory("TokenVaultV2");
        tokenVault = await upgrades.upgradeProxy(await tokenVault.getAddress(), TokenVaultV2);
        await tokenVault.initializeV2(YIELD_RATE, pauser.address);

        // Pause and unpause to test V2 functionality
        await tokenVault.connect(pauser).pauseDeposits();
        await tokenVault.connect(pauser).unpauseDeposits();

        // Make additional deposit in V2
        await tokenVault.connect(user1).deposit(ethers.parseEther("500"));
    });

    describe("State Preservation", function () {
        it("should preserve all V2 state after upgrade", async function () {
            const user1BalanceBefore = await tokenVault.balanceOf(user1.address);
            const user2BalanceBefore = await tokenVault.balanceOf(user2.address);
            const totalDepositsBefore = await tokenVault.totalDeposits();
            const yieldRateBefore = await tokenVault.getYieldRate();
            const depositFeeBefore = await tokenVault.getDepositFee();
            const isPausedBefore = await tokenVault.isDepositsPaused();

            // Upgrade to V3
            const TokenVaultV3 = await ethers.getContractFactory("TokenVaultV3");
            tokenVault = await upgrades.upgradeProxy(await tokenVault.getAddress(), TokenVaultV3);
            await tokenVault.initializeV3(WITHDRAWAL_DELAY);

            expect(await tokenVault.balanceOf(user1.address)).to.equal(user1BalanceBefore);
            expect(await tokenVault.balanceOf(user2.address)).to.equal(user2BalanceBefore);
            expect(await tokenVault.totalDeposits()).to.equal(totalDepositsBefore);
            expect(await tokenVault.getYieldRate()).to.equal(yieldRateBefore);
            expect(await tokenVault.getDepositFee()).to.equal(depositFeeBefore);
            expect(await tokenVault.isDepositsPaused()).to.equal(isPausedBefore);
        });

        it("should maintain all roles after upgrade", async function () {
            const DEFAULT_ADMIN_ROLE = ethers.ZeroHash;
            const UPGRADER_ROLE = ethers.keccak256(ethers.toUtf8Bytes("UPGRADER_ROLE"));
            const PAUSER_ROLE = ethers.keccak256(ethers.toUtf8Bytes("PAUSER_ROLE"));

            // Upgrade to V3
            const TokenVaultV3 = await ethers.getContractFactory("TokenVaultV3");
            tokenVault = await upgrades.upgradeProxy(await tokenVault.getAddress(), TokenVaultV3);
            await tokenVault.initializeV3(WITHDRAWAL_DELAY);

            expect(await tokenVault.hasRole(DEFAULT_ADMIN_ROLE, owner.address)).to.be.true;
            expect(await tokenVault.hasRole(UPGRADER_ROLE, owner.address)).to.be.true;
            expect(await tokenVault.hasRole(PAUSER_ROLE, pauser.address)).to.be.true;
        });

        it("should preserve yield calculation after upgrade", async function () {
            // Fast forward time
            await time.increase(30 * 24 * 60 * 60); // 30 days

            const yieldBefore = await tokenVault.getUserYield(user1.address);

            // Upgrade to V3
            const TokenVaultV3 = await ethers.getContractFactory("TokenVaultV3");
            tokenVault = await upgrades.upgradeProxy(await tokenVault.getAddress(), TokenVaultV3);
            await tokenVault.initializeV3(WITHDRAWAL_DELAY);

            const yieldAfter = await tokenVault.getUserYield(user1.address);

            // Yield should be approximately the same (allowing for small time difference)
            expect(yieldAfter).to.be.closeTo(yieldBefore, ethers.parseEther("0.1"));
        });
    });

    describe("V3 New Features", function () {
        beforeEach(async function () {
            // Upgrade to V3
            const TokenVaultV3 = await ethers.getContractFactory("TokenVaultV3");
            tokenVault = await upgrades.upgradeProxy(await tokenVault.getAddress(), TokenVaultV3);
            await tokenVault.initializeV3(WITHDRAWAL_DELAY);
        });

        it("should allow setting withdrawal delay", async function () {
            const newDelay = 48 * 60 * 60; // 48 hours
            await expect(tokenVault.connect(owner).setWithdrawalDelay(newDelay))
                .to.emit(tokenVault, "WithdrawalDelaySet")
                .withArgs(WITHDRAWAL_DELAY, newDelay);

            expect(await tokenVault.getWithdrawalDelay()).to.equal(newDelay);
        });

        it("should handle withdrawal requests correctly", async function () {
            const withdrawAmount = ethers.parseEther("500");

            await expect(tokenVault.connect(user1).requestWithdrawal(withdrawAmount))
                .to.emit(tokenVault, "WithdrawalRequested");

            const [amount, requestTime] = await tokenVault.getWithdrawalRequest(user1.address);
            expect(amount).to.equal(withdrawAmount);
            expect(requestTime).to.be.greaterThan(0);
        });

        it("should enforce withdrawal delay", async function () {
            const withdrawAmount = ethers.parseEther("500");

            await tokenVault.connect(user1).requestWithdrawal(withdrawAmount);

            // Try to execute immediately (should fail)
            await expect(
                tokenVault.connect(user1).executeWithdrawal()
            ).to.be.revertedWith("TokenVault: withdrawal delay not met");
        });

        it("should allow withdrawal after delay period", async function () {
            const withdrawAmount = ethers.parseEther("500");
            const balanceBefore = await tokenVault.balanceOf(user1.address);

            await tokenVault.connect(user1).requestWithdrawal(withdrawAmount);

            // Fast forward past the delay
            await time.increase(WITHDRAWAL_DELAY + 1);

            await expect(tokenVault.connect(user1).executeWithdrawal())
                .to.emit(tokenVault, "WithdrawalExecuted")
                .withArgs(user1.address, withdrawAmount);

            expect(await tokenVault.balanceOf(user1.address)).to.equal(balanceBefore - withdrawAmount);
        });

        it("should allow emergency withdrawals", async function () {
            const userBalance = await tokenVault.balanceOf(user1.address);

            await expect(tokenVault.connect(user1).emergencyWithdraw())
                .to.emit(tokenVault, "EmergencyWithdrawal")
                .withArgs(user1.address, userBalance);

            expect(await tokenVault.balanceOf(user1.address)).to.equal(0);
            expect(await mockToken.balanceOf(user1.address)).to.be.greaterThan(0);
        });

        it("should prevent premature withdrawal execution", async function () {
            const withdrawAmount = ethers.parseEther("500");

            await tokenVault.connect(user1).requestWithdrawal(withdrawAmount);

            // Fast forward only half the delay
            await time.increase(WITHDRAWAL_DELAY / 2);

            await expect(
                tokenVault.connect(user1).executeWithdrawal()
            ).to.be.revertedWith("TokenVault: withdrawal delay not met");
        });

        it("should clear withdrawal request after execution", async function () {
            const withdrawAmount = ethers.parseEther("500");

            await tokenVault.connect(user1).requestWithdrawal(withdrawAmount);
            await time.increase(WITHDRAWAL_DELAY + 1);
            await tokenVault.connect(user1).executeWithdrawal();

            const [amount, requestTime] = await tokenVault.getWithdrawalRequest(user1.address);
            expect(amount).to.equal(0);
            expect(requestTime).to.equal(0);
        });

        it("should cancel previous request when making new request", async function () {
            await tokenVault.connect(user1).requestWithdrawal(ethers.parseEther("500"));

            // Make a new request
            const newAmount = ethers.parseEther("300");
            await tokenVault.connect(user1).requestWithdrawal(newAmount);

            const [amount, requestTime] = await tokenVault.getWithdrawalRequest(user1.address);
            expect(amount).to.equal(newAmount);
        });

        it("should prevent withdrawal request exceeding balance", async function () {
            const userBalance = await tokenVault.balanceOf(user1.address);
            const excessAmount = userBalance + ethers.parseEther("1");

            await expect(
                tokenVault.connect(user1).requestWithdrawal(excessAmount)
            ).to.be.revertedWith("TokenVault: insufficient balance");
        });

        it("should prevent execution without pending request", async function () {
            await expect(
                tokenVault.connect(user2).executeWithdrawal()
            ).to.be.revertedWith("TokenVault: no pending withdrawal");
        });

        it("should clear pending request on emergency withdrawal", async function () {
            await tokenVault.connect(user1).requestWithdrawal(ethers.parseEther("500"));
            await tokenVault.connect(user1).emergencyWithdraw();

            const [amount, requestTime] = await tokenVault.getWithdrawalRequest(user1.address);
            expect(amount).to.equal(0);
            expect(requestTime).to.equal(0);
        });

        it("should reject zero amount withdrawal requests", async function () {
            await expect(
                tokenVault.connect(user1).requestWithdrawal(0)
            ).to.be.revertedWith("TokenVault: amount must be greater than 0");
        });

        it("should reject emergency withdrawal with zero balance", async function () {
            const [, , , user3] = await ethers.getSigners();
            await expect(
                tokenVault.connect(user3).emergencyWithdraw()
            ).to.be.revertedWith("TokenVault: no balance to withdraw");
        });
    });

    describe("V3 Withdraw Override", function () {
        beforeEach(async function () {
            const TokenVaultV3 = await ethers.getContractFactory("TokenVaultV3");
            tokenVault = await upgrades.upgradeProxy(await tokenVault.getAddress(), TokenVaultV3);
            await tokenVault.initializeV3(WITHDRAWAL_DELAY);
        });

        it("should disable direct withdraw function in V3", async function () {
            await expect(
                tokenVault.connect(user1).withdraw(ethers.parseEther("100"))
            ).to.be.revertedWith("TokenVault: use requestWithdrawal and executeWithdrawal in V3");
        });
    });

    describe("Version Check", function () {
        it("should return correct version after upgrade", async function () {
            expect(await tokenVault.getImplementationVersion()).to.equal("v2.0.0");

            const TokenVaultV3 = await ethers.getContractFactory("TokenVaultV3");
            tokenVault = await upgrades.upgradeProxy(await tokenVault.getAddress(), TokenVaultV3);
            await tokenVault.initializeV3(WITHDRAWAL_DELAY);

            expect(await tokenVault.getImplementationVersion()).to.equal("v3.0.0");
        });
    });

    describe("Backward Compatibility", function () {
        beforeEach(async function () {
            const TokenVaultV3 = await ethers.getContractFactory("TokenVaultV3");
            tokenVault = await upgrades.upgradeProxy(await tokenVault.getAddress(), TokenVaultV3);
            await tokenVault.initializeV3(WITHDRAWAL_DELAY);
        });

        it("should still allow deposits", async function () {
            const depositAmount = ethers.parseEther("1000");
            await expect(tokenVault.connect(user1).deposit(depositAmount))
                .to.not.be.reverted;
        });

        it("should still calculate yield correctly", async function () {
            await time.increase(30 * 24 * 60 * 60); // 30 days
            const yield = await tokenVault.getUserYield(user1.address);
            expect(yield).to.be.greaterThan(0);
        });

        it("should still allow claiming yield", async function () {
            await time.increase(30 * 24 * 60 * 60);
            await expect(tokenVault.connect(user1).claimYield())
                .to.not.be.reverted;
        });

        it("should still allow pausing/unpausing", async function () {
            await expect(tokenVault.connect(pauser).pauseDeposits())
                .to.not.be.reverted;

            await expect(tokenVault.connect(pauser).unpauseDeposits())
                .to.not.be.reverted;
        });
    });
});
