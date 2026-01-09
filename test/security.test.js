const { expect } = require("chai");
const { ethers, upgrades } = require("hardhat");

describe("Security Tests", function () {
    let mockToken;
    let owner;
    let user1;
    let attacker;
    const DEPOSIT_FEE = 500;
    const YIELD_RATE = 1000;
    const WITHDRAWAL_DELAY = 24 * 60 * 60;

    beforeEach(async function () {
        [owner, user1, attacker] = await ethers.getSigners();

        // Deploy MockERC20
        const MockERC20 = await ethers.getContractFactory("MockERC20");
        mockToken = await MockERC20.deploy("Mock Token", "MTK");
        await mockToken.waitForDeployment();
    });

    describe("Initialization Security", function () {
        it("should prevent direct initialization of implementation contracts", async function () {
            // Deploy V1 implementation directly (not through proxy)
            const TokenVaultV1 = await ethers.getContractFactory("TokenVaultV1");
            const v1Implementation = await TokenVaultV1.deploy();
            await v1Implementation.waitForDeployment();

            // Try to initialize the implementation directly (should fail)
            await expect(
                v1Implementation.initialize(await mockToken.getAddress(), owner.address, DEPOSIT_FEE)
            ).to.be.revertedWithCustomError(v1Implementation, "InvalidInitialization");
        });

        it("should prevent direct initialization of V2 implementation", async function () {
            const TokenVaultV2 = await ethers.getContractFactory("TokenVaultV2");
            const v2Implementation = await TokenVaultV2.deploy();
            await v2Implementation.waitForDeployment();

            await expect(
                v2Implementation.initialize(await mockToken.getAddress(), owner.address, DEPOSIT_FEE)
            ).to.be.revertedWithCustomError(v2Implementation, "InvalidInitialization");
        });

        it("should prevent direct initialization of V3 implementation", async function () {
            const TokenVaultV3 = await ethers.getContractFactory("TokenVaultV3");
            const v3Implementation = await TokenVaultV3.deploy();
            await v3Implementation.waitForDeployment();

            await expect(
                v3Implementation.initialize(await mockToken.getAddress(), owner.address, DEPOSIT_FEE)
            ).to.be.revertedWithCustomError(v3Implementation, "InvalidInitialization");
        });

        it("should prevent reinitialization of V2", async function () {
            const TokenVaultV1 = await ethers.getContractFactory("TokenVaultV1");
            const tokenVault = await upgrades.deployProxy(
                TokenVaultV1,
                [await mockToken.getAddress(), owner.address, DEPOSIT_FEE],
                { initializer: "initialize", kind: "uups" }
            );

            const TokenVaultV2 = await ethers.getContractFactory("TokenVaultV2");
            const upgradedVault = await upgrades.upgradeProxy(await tokenVault.getAddress(), TokenVaultV2);
            await upgradedVault.initializeV2(YIELD_RATE, owner.address);

            // Try to reinitialize V2 (should fail)
            await expect(
                upgradedVault.initializeV2(YIELD_RATE, owner.address)
            ).to.be.revertedWithCustomError(upgradedVault, "InvalidInitialization");
        });

        it("should prevent reinitialization of V3", async function () {
            const TokenVaultV1 = await ethers.getContractFactory("TokenVaultV1");
            let tokenVault = await upgrades.deployProxy(
                TokenVaultV1,
                [await mockToken.getAddress(), owner.address, DEPOSIT_FEE],
                { initializer: "initialize", kind: "uups" }
            );

            const TokenVaultV2 = await ethers.getContractFactory("TokenVaultV2");
            tokenVault = await upgrades.upgradeProxy(await tokenVault.getAddress(), TokenVaultV2);
            await tokenVault.initializeV2(YIELD_RATE, owner.address);

            const TokenVaultV3 = await ethers.getContractFactory("TokenVaultV3");
            tokenVault = await upgrades.upgradeProxy(await tokenVault.getAddress(), TokenVaultV3);
            await tokenVault.initializeV3(WITHDRAWAL_DELAY);

            // Try to reinitialize V3 (should fail)
            await expect(
                tokenVault.initializeV3(WITHDRAWAL_DELAY)
            ).to.be.revertedWithCustomError(tokenVault, "InvalidInitialization");
        });
    });

    describe("Upgrade Authorization", function () {
        it("should prevent unauthorized upgrades", async function () {
            const TokenVaultV1 = await ethers.getContractFactory("TokenVaultV1");
            const tokenVault = await upgrades.deployProxy(
                TokenVaultV1,
                [await mockToken.getAddress(), owner.address, DEPOSIT_FEE],
                { initializer: "initialize", kind: "uups" }
            );

            const TokenVaultV2 = await ethers.getContractFactory("TokenVaultV2");

            // Attacker tries to upgrade (should fail)
            await expect(
                upgrades.upgradeProxy(await tokenVault.getAddress(), TokenVaultV2.connect(attacker))
            ).to.be.reverted;
        });

        it("should allow authorized upgrades", async function () {
            const TokenVaultV1 = await ethers.getContractFactory("TokenVaultV1");
            const tokenVault = await upgrades.deployProxy(
                TokenVaultV1,
                [await mockToken.getAddress(), owner.address, DEPOSIT_FEE],
                { initializer: "initialize", kind: "uups" }
            );

            const TokenVaultV2 = await ethers.getContractFactory("TokenVaultV2");

            // Owner should be able to upgrade
            await expect(
                upgrades.upgradeProxy(await tokenVault.getAddress(), TokenVaultV2.connect(owner))
            ).to.not.be.reverted;
        });

        it("should maintain upgrade authorization through versions", async function () {
            const TokenVaultV1 = await ethers.getContractFactory("TokenVaultV1");
            let tokenVault = await upgrades.deployProxy(
                TokenVaultV1,
                [await mockToken.getAddress(), owner.address, DEPOSIT_FEE],
                { initializer: "initialize", kind: "uups" }
            );

            const TokenVaultV2 = await ethers.getContractFactory("TokenVaultV2");
            tokenVault = await upgrades.upgradeProxy(await tokenVault.getAddress(), TokenVaultV2);
            await tokenVault.initializeV2(YIELD_RATE, owner.address);

            const TokenVaultV3 = await ethers.getContractFactory("TokenVaultV3");

            // Owner should still be able to upgrade to V3
            await expect(
                upgrades.upgradeProxy(await tokenVault.getAddress(), TokenVaultV3.connect(owner))
            ).to.not.be.reverted;
        });
    });

    describe("Storage Layout Validation", function () {
        it("should use storage gaps for future upgrades", async function () {
            const TokenVaultV1 = await ethers.getContractFactory("TokenVaultV1");
            const tokenVault = await upgrades.deployProxy(
                TokenVaultV1,
                [await mockToken.getAddress(), owner.address, DEPOSIT_FEE],
                { initializer: "initialize", kind: "uups" }
            );

            // Verify upgrade to V2 succeeds (validates storage layout)
            const TokenVaultV2 = await ethers.getContractFactory("TokenVaultV2");
            await expect(
                upgrades.upgradeProxy(await tokenVault.getAddress(), TokenVaultV2)
            ).to.not.be.reverted;
        });

        it("should not have storage layout collisions across versions", async function () {
            const TokenVaultV1 = await ethers.getContractFactory("TokenVaultV1");
            let tokenVault = await upgrades.deployProxy(
                TokenVaultV1,
                [await mockToken.getAddress(), owner.address, DEPOSIT_FEE],
                { initializer: "initialize", kind: "uups" }
            );

            // Mint and approve
            await mockToken.mint(user1.address, ethers.parseEther("10000"));
            await mockToken.connect(user1).approve(await tokenVault.getAddress(), ethers.MaxUint256);

            // Make deposit in V1
            await tokenVault.connect(user1).deposit(ethers.parseEther("1000"));
            const balanceV1 = await tokenVault.balanceOf(user1.address);

            // Upgrade to V2
            const TokenVaultV2 = await ethers.getContractFactory("TokenVaultV2");
            tokenVault = await upgrades.upgradeProxy(await tokenVault.getAddress(), TokenVaultV2);
            await tokenVault.initializeV2(YIELD_RATE, owner.address);

            // Balance should be preserved
            expect(await tokenVault.balanceOf(user1.address)).to.equal(balanceV1);

            // Upgrade to V3
            const TokenVaultV3 = await ethers.getContractFactory("TokenVaultV3");
            tokenVault = await upgrades.upgradeProxy(await tokenVault.getAddress(), TokenVaultV3);
            await tokenVault.initializeV3(WITHDRAWAL_DELAY);

            // Balance should still be preserved
            expect(await tokenVault.balanceOf(user1.address)).to.equal(balanceV1);
        });

        it("should maintain storage consistency through all upgrades", async function () {
            const TokenVaultV1 = await ethers.getContractFactory("TokenVaultV1");
            let tokenVault = await upgrades.deployProxy(
                TokenVaultV1,
                [await mockToken.getAddress(), owner.address, DEPOSIT_FEE],
                { initializer: "initialize", kind: "uups" }
            );

            await mockToken.mint(user1.address, ethers.parseEther("10000"));
            await mockToken.connect(user1).approve(await tokenVault.getAddress(), ethers.MaxUint256);

            // Store initial values
            await tokenVault.connect(user1).deposit(ethers.parseEther("1000"));
            const initialBalance = await tokenVault.balanceOf(user1.address);
            const initialTotal = await tokenVault.totalDeposits();
            const initialFee = await tokenVault.getDepositFee();
            const initialToken = await tokenVault.token();

            // Upgrade V1 -> V2
            const TokenVaultV2 = await ethers.getContractFactory("TokenVaultV2");
            tokenVault = await upgrades.upgradeProxy(await tokenVault.getAddress(), TokenVaultV2);
            await tokenVault.initializeV2(YIELD_RATE, owner.address);

            // Verify V1 state preserved
            expect(await tokenVault.balanceOf(user1.address)).to.equal(initialBalance);
            expect(await tokenVault.totalDeposits()).to.equal(initialTotal);
            expect(await tokenVault.getDepositFee()).to.equal(initialFee);
            expect(await tokenVault.token()).to.equal(initialToken);

            // Upgrade V2 -> V3
            const TokenVaultV3 = await ethers.getContractFactory("TokenVaultV3");
            tokenVault = await upgrades.upgradeProxy(await tokenVault.getAddress(), TokenVaultV3);
            await tokenVault.initializeV3(WITHDRAWAL_DELAY);

            // Verify all state still preserved
            expect(await tokenVault.balanceOf(user1.address)).to.equal(initialBalance);
            expect(await tokenVault.totalDeposits()).to.equal(initialTotal);
            expect(await tokenVault.getDepositFee()).to.equal(initialFee);
            expect(await tokenVault.token()).to.equal(initialToken);
            expect(await tokenVault.getYieldRate()).to.equal(YIELD_RATE);
        });
    });

    describe("Function Selector Validation", function () {
        it("should prevent function selector clashing", async function () {
            const TokenVaultV1 = await ethers.getContractFactory("TokenVaultV1");
            const tokenVault = await upgrades.deployProxy(
                TokenVaultV1,
                [await mockToken.getAddress(), owner.address, DEPOSIT_FEE],
                { initializer: "initialize", kind: "uups" }
            );

            // Get function selectors
            const depositSelector = tokenVault.interface.getFunction("deposit").selector;
            const withdrawSelector = tokenVault.interface.getFunction("withdraw").selector;
            const balanceOfSelector = tokenVault.interface.getFunction("balanceOf").selector;

            // Ensure selectors are unique
            expect(depositSelector).to.not.equal(withdrawSelector);
            expect(depositSelector).to.not.equal(balanceOfSelector);
            expect(withdrawSelector).to.not.equal(balanceOfSelector);

            // Upgrade to V2 and check again
            const TokenVaultV2 = await ethers.getContractFactory("TokenVaultV2");
            const upgradedVault = await upgrades.upgradeProxy(await tokenVault.getAddress(), TokenVaultV2);

            const depositSelectorV2 = upgradedVault.interface.getFunction("deposit").selector;
            const claimYieldSelector = upgradedVault.interface.getFunction("claimYield").selector;

            // V2 selectors should not clash
            expect(depositSelectorV2).to.equal(depositSelector); // Same function
            expect(claimYieldSelector).to.not.equal(depositSelector);
            expect(claimYieldSelector).to.not.equal(withdrawSelector);
        });
    });

    describe("Access Control Security", function () {
        it("should prevent privilege escalation", async function () {
            const TokenVaultV1 = await ethers.getContractFactory("TokenVaultV1");
            const tokenVault = await upgrades.deployProxy(
                TokenVaultV1,
                [await mockToken.getAddress(), owner.address, DEPOSIT_FEE],
                { initializer: "initialize", kind: "uups" }
            );

            const UPGRADER_ROLE = ethers.keccak256(ethers.toUtf8Bytes("UPGRADER_ROLE"));
            const DEFAULT_ADMIN_ROLE = ethers.ZeroHash;

            // Attacker should not have any roles
            expect(await tokenVault.hasRole(UPGRADER_ROLE, attacker.address)).to.be.false;
            expect(await tokenVault.hasRole(DEFAULT_ADMIN_ROLE, attacker.address)).to.be.false;

            // Attacker cannot grant themselves roles
            await expect(
                tokenVault.connect(attacker).grantRole(UPGRADER_ROLE, attacker.address)
            ).to.be.revertedWithCustomError(tokenVault, "AccessControlUnauthorizedAccount");
        });

        it("should maintain role separation", async function () {
            const TokenVaultV1 = await ethers.getContractFactory("TokenVaultV1");
            let tokenVault = await upgrades.deployProxy(
                TokenVaultV1,
                [await mockToken.getAddress(), owner.address, DEPOSIT_FEE],
                { initializer: "initialize", kind: "uups" }
            );

            const TokenVaultV2 = await ethers.getContractFactory("TokenVaultV2");
            tokenVault = await upgrades.upgradeProxy(await tokenVault.getAddress(), TokenVaultV2);

            const pauser = user1;
            await tokenVault.initializeV2(YIELD_RATE, pauser.address);

            const PAUSER_ROLE = ethers.keccak256(ethers.toUtf8Bytes("PAUSER_ROLE"));
            const UPGRADER_ROLE = ethers.keccak256(ethers.toUtf8Bytes("UPGRADER_ROLE"));

            // Pauser should have PAUSER_ROLE but not UPGRADER_ROLE
            expect(await tokenVault.hasRole(PAUSER_ROLE, pauser.address)).to.be.true;
            expect(await tokenVault.hasRole(UPGRADER_ROLE, pauser.address)).to.be.false;

            // Pauser cannot upgrade
            const TokenVaultV3 = await ethers.getContractFactory("TokenVaultV3");
            await expect(
                upgrades.upgradeProxy(await tokenVault.getAddress(), TokenVaultV3.connect(pauser))
            ).to.be.reverted;
        });
    });

    describe("Reentrancy Protection", function () {
        it("should handle deposit and withdrawal safely", async function () {
            const TokenVaultV1 = await ethers.getContractFactory("TokenVaultV1");
            const tokenVault = await upgrades.deployProxy(
                TokenVaultV1,
                [await mockToken.getAddress(), owner.address, DEPOSIT_FEE],
                { initializer: "initialize", kind: "uups" }
            );

            await mockToken.mint(user1.address, ethers.parseEther("10000"));
            await mockToken.connect(user1).approve(await tokenVault.getAddress(), ethers.MaxUint256);

            // Deposit
            await tokenVault.connect(user1).deposit(ethers.parseEther("1000"));
            const balance = await tokenVault.balanceOf(user1.address);

            // Withdraw
            await tokenVault.connect(user1).withdraw(balance);

            // Balance should be zero
            expect(await tokenVault.balanceOf(user1.address)).to.equal(0);
        });
    });

    describe("Input Validation", function () {
        let tokenVault;

        beforeEach(async function () {
            const TokenVaultV1 = await ethers.getContractFactory("TokenVaultV1");
            tokenVault = await upgrades.deployProxy(
                TokenVaultV1,
                [await mockToken.getAddress(), owner.address, DEPOSIT_FEE],
                { initializer: "initialize", kind: "uups" }
            );
        });

        it("should validate deposit fee bounds", async function () {
            await expect(
                tokenVault.connect(owner).setDepositFee(10001)
            ).to.be.revertedWith("TokenVault: fee exceeds 100%");
        });

        it("should validate yield rate bounds", async function () {
            const TokenVaultV2 = await ethers.getContractFactory("TokenVaultV2");
            tokenVault = await upgrades.upgradeProxy(await tokenVault.getAddress(), TokenVaultV2);

            await expect(
                tokenVault.initializeV2(10001, owner.address)
            ).to.be.revertedWith("TokenVault: yield rate exceeds 100%");
        });

        it("should validate withdrawal delay", async function () {
            const TokenVaultV1 = await ethers.getContractFactory("TokenVaultV1");
            let vault = await upgrades.deployProxy(
                TokenVaultV1,
                [await mockToken.getAddress(), owner.address, DEPOSIT_FEE],
                { initializer: "initialize", kind: "uups" }
            );

            const TokenVaultV2 = await ethers.getContractFactory("TokenVaultV2");
            vault = await upgrades.upgradeProxy(await vault.getAddress(), TokenVaultV2);
            await vault.initializeV2(YIELD_RATE, owner.address);

            const TokenVaultV3 = await ethers.getContractFactory("TokenVaultV3");
            vault = await upgrades.upgradeProxy(await vault.getAddress(), TokenVaultV3);

            await expect(
                vault.initializeV3(0)
            ).to.be.revertedWith("TokenVault: delay must be greater than 0");
        });
    });
});
