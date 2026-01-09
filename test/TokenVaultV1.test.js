const { expect } = require("chai");
const { ethers, upgrades } = require("hardhat");

describe("TokenVaultV1", function () {
    let tokenVault;
    let mockToken;
    let owner;
    let user1;
    let user2;
    const DEPOSIT_FEE = 500; // 5%
    const INITIAL_SUPPLY = ethers.parseEther("1000000");

    beforeEach(async function () {
        [owner, user1, user2] = await ethers.getSigners();

        // Deploy MockERC20
        const MockERC20 = await ethers.getContractFactory("MockERC20");
        mockToken = await MockERC20.deploy("Mock Token", "MTK");
        await mockToken.waitForDeployment();

        // Deploy TokenVaultV1 as upgradeable proxy
        const TokenVaultV1 = await ethers.getContractFactory("TokenVaultV1");
        tokenVault = await upgrades.deployProxy(
            TokenVaultV1,
            [await mockToken.getAddress(), owner.address, DEPOSIT_FEE],
            { initializer: "initialize", kind: "uups" }
        );
        await tokenVault.waitForDeployment();

        // Mint tokens to users
        await mockToken.mint(user1.address, ethers.parseEther("10000"));
        await mockToken.mint(user2.address, ethers.parseEther("10000"));

        // Approve vault to spend tokens
        await mockToken.connect(user1).approve(await tokenVault.getAddress(), ethers.MaxUint256);
        await mockToken.connect(user2).approve(await tokenVault.getAddress(), ethers.MaxUint256);
    });

    describe("Initialization", function () {
        it("should initialize with correct parameters", async function () {
            expect(await tokenVault.token()).to.equal(await mockToken.getAddress());
            expect(await tokenVault.getDepositFee()).to.equal(DEPOSIT_FEE);
            expect(await tokenVault.totalDeposits()).to.equal(0);
            expect(await tokenVault.getImplementationVersion()).to.equal("v1.0.0");

            // Check roles
            const DEFAULT_ADMIN_ROLE = ethers.ZeroHash;
            const UPGRADER_ROLE = ethers.keccak256(ethers.toUtf8Bytes("UPGRADER_ROLE"));

            expect(await tokenVault.hasRole(DEFAULT_ADMIN_ROLE, owner.address)).to.be.true;
            expect(await tokenVault.hasRole(UPGRADER_ROLE, owner.address)).to.be.true;
        });

        it("should prevent reinitialization", async function () {
            await expect(
                tokenVault.initialize(await mockToken.getAddress(), owner.address, DEPOSIT_FEE)
            ).to.be.revertedWithCustomError(tokenVault, "InvalidInitialization");
        });

        it("should reject zero address for token", async function () {
            const TokenVaultV1 = await ethers.getContractFactory("TokenVaultV1");
            await expect(
                upgrades.deployProxy(
                    TokenVaultV1,
                    [ethers.ZeroAddress, owner.address, DEPOSIT_FEE],
                    { initializer: "initialize", kind: "uups" }
                )
            ).to.be.revertedWith("TokenVault: token is zero address");
        });

        it("should reject zero address for admin", async function () {
            const TokenVaultV1 = await ethers.getContractFactory("TokenVaultV1");
            await expect(
                upgrades.deployProxy(
                    TokenVaultV1,
                    [await mockToken.getAddress(), ethers.ZeroAddress, DEPOSIT_FEE],
                    { initializer: "initialize", kind: "uups" }
                )
            ).to.be.revertedWith("TokenVault: admin is zero address");
        });

        it("should reject deposit fee over 100%", async function () {
            const TokenVaultV1 = await ethers.getContractFactory("TokenVaultV1");
            await expect(
                upgrades.deployProxy(
                    TokenVaultV1,
                    [await mockToken.getAddress(), owner.address, 10001],
                    { initializer: "initialize", kind: "uups" }
                )
            ).to.be.revertedWith("TokenVault: fee exceeds 100%");
        });
    });

    describe("Deposits", function () {
        it("should allow deposits and update balances", async function () {
            const depositAmount = ethers.parseEther("1000");
            const expectedFee = (depositAmount * BigInt(DEPOSIT_FEE)) / BigInt(10000);
            const expectedNetAmount = depositAmount - expectedFee;

            await expect(tokenVault.connect(user1).deposit(depositAmount))
                .to.emit(tokenVault, "Deposited")
                .withArgs(user1.address, depositAmount, expectedFee, expectedNetAmount);

            expect(await tokenVault.balanceOf(user1.address)).to.equal(expectedNetAmount);
            expect(await tokenVault.totalDeposits()).to.equal(expectedNetAmount);
        });

        it("should deduct deposit fee correctly", async function () {
            const depositAmount = ethers.parseEther("1000");
            const expectedFee = ethers.parseEther("50"); // 5% of 1000
            const expectedNetAmount = ethers.parseEther("950");

            await tokenVault.connect(user1).deposit(depositAmount);

            expect(await tokenVault.balanceOf(user1.address)).to.equal(expectedNetAmount);
            expect(await mockToken.balanceOf(await tokenVault.getAddress())).to.equal(depositAmount);
        });

        it("should handle multiple deposits correctly", async function () {
            await tokenVault.connect(user1).deposit(ethers.parseEther("1000"));
            await tokenVault.connect(user2).deposit(ethers.parseEther("2000"));

            const user1NetAmount = ethers.parseEther("950"); // 1000 - 5%
            const user2NetAmount = ethers.parseEther("1900"); // 2000 - 5%

            expect(await tokenVault.balanceOf(user1.address)).to.equal(user1NetAmount);
            expect(await tokenVault.balanceOf(user2.address)).to.equal(user2NetAmount);
            expect(await tokenVault.totalDeposits()).to.equal(user1NetAmount + user2NetAmount);
        });

        it("should reject zero amount deposits", async function () {
            await expect(
                tokenVault.connect(user1).deposit(0)
            ).to.be.revertedWith("TokenVault: amount must be greater than 0");
        });

        it("should reject deposits without approval", async function () {
            const user3 = (await ethers.getSigners())[3];
            await mockToken.mint(user3.address, ethers.parseEther("1000"));

            await expect(
                tokenVault.connect(user3).deposit(ethers.parseEther("1000"))
            ).to.be.reverted;
        });
    });

    describe("Withdrawals", function () {
        beforeEach(async function () {
            // User1 deposits 1000 tokens (receives 950 after 5% fee)
            await tokenVault.connect(user1).deposit(ethers.parseEther("1000"));
        });

        it("should allow withdrawals and update balances", async function () {
            const withdrawAmount = ethers.parseEther("500");
            const balanceBefore = await tokenVault.balanceOf(user1.address);

            await expect(tokenVault.connect(user1).withdraw(withdrawAmount))
                .to.emit(tokenVault, "Withdrawn")
                .withArgs(user1.address, withdrawAmount);

            expect(await tokenVault.balanceOf(user1.address)).to.equal(balanceBefore - withdrawAmount);
            expect(await mockToken.balanceOf(user1.address)).to.equal(ethers.parseEther("9500")); // 9000 + 500
        });

        it("should prevent withdrawal of more than balance", async function () {
            const userBalance = await tokenVault.balanceOf(user1.address);
            const excessAmount = userBalance + ethers.parseEther("1");

            await expect(
                tokenVault.connect(user1).withdraw(excessAmount)
            ).to.be.revertedWith("TokenVault: insufficient balance");
        });

        it("should reject zero amount withdrawals", async function () {
            await expect(
                tokenVault.connect(user1).withdraw(0)
            ).to.be.revertedWith("TokenVault: amount must be greater than 0");
        });

        it("should prevent withdrawal with zero balance", async function () {
            await expect(
                tokenVault.connect(user2).withdraw(ethers.parseEther("100"))
            ).to.be.revertedWith("TokenVault: insufficient balance");
        });

        it("should update total deposits correctly after withdrawal", async function () {
            const totalBefore = await tokenVault.totalDeposits();
            const withdrawAmount = ethers.parseEther("500");

            await tokenVault.connect(user1).withdraw(withdrawAmount);

            expect(await tokenVault.totalDeposits()).to.equal(totalBefore - withdrawAmount);
        });
    });

    describe("Access Control", function () {
        it("should allow admin to set deposit fee", async function () {
            const newFee = 1000; // 10%
            await expect(tokenVault.connect(owner).setDepositFee(newFee))
                .to.emit(tokenVault, "DepositFeeUpdated")
                .withArgs(DEPOSIT_FEE, newFee);

            expect(await tokenVault.getDepositFee()).to.equal(newFee);
        });

        it("should prevent non-admin from setting deposit fee", async function () {
            const DEFAULT_ADMIN_ROLE = ethers.ZeroHash;
            await expect(
                tokenVault.connect(user1).setDepositFee(1000)
            ).to.be.revertedWithCustomError(tokenVault, "AccessControlUnauthorizedAccount");
        });

        it("should prevent non-upgrader from upgrading", async function () {
            const TokenVaultV2 = await ethers.getContractFactory("TokenVaultV2");
            await expect(
                upgrades.upgradeProxy(await tokenVault.getAddress(), TokenVaultV2.connect(user1))
            ).to.be.reverted;
        });
    });

    describe("View Functions", function () {
        it("should return correct balance for user", async function () {
            expect(await tokenVault.balanceOf(user1.address)).to.equal(0);

            await tokenVault.connect(user1).deposit(ethers.parseEther("1000"));
            expect(await tokenVault.balanceOf(user1.address)).to.equal(ethers.parseEther("950"));
        });

        it("should return correct total deposits", async function () {
            await tokenVault.connect(user1).deposit(ethers.parseEther("1000"));
            await tokenVault.connect(user2).deposit(ethers.parseEther("2000"));

            const expectedTotal = ethers.parseEther("950") + ethers.parseEther("1900");
            expect(await tokenVault.totalDeposits()).to.equal(expectedTotal);
        });
    });
});
