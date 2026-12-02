// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Test} from "forge-std/Test.sol";
import {ISafe} from "@safe/interfaces/ISafe.sol";
import {Enum} from "@safe/libraries/Enum.sol";
import {PinRegistry} from "../../src/core/PinRegistry.sol";
import {PolicyEngine} from "../../src/core/PolicyEngine.sol";
import {Schema} from "../../src/core/Schema.sol";
import {TxFacts} from "../../src/core/TxFacts.sol";
import {Catalog} from "../../src/core/Catalog.sol";
import {FengceGuardV3} from "../../src/safe/FengceGuardV3.sol";
import {FengceRulesV3} from "../../src/safe/FengceRulesV3.sol";
import {FengceSetupV3} from "../../src/safe/FengceSetupV3.sol";
import {LimitsLib} from "../../script/LimitsLib.sol";
import {V3Lib} from "../../script/V3Lib.sol";

interface IFactoryFC {
    function createProxyWithNonce(address singleton, bytes memory initializer, uint256 saltNonce) external returns (address);
}

interface IBeaconFC {
    function implementation() external view returns (address);
}

interface IERC20FC {
    function transfer(address to, uint256 amount) external returns (bool);
}

/// Fork test on live X Layer, against the mainnet FengceGuardV3 and FengceSetupV3: when a pinned processor's code, the
/// circuit beacon's implementation, or the code behind a REF-built circuit changes, the guard refuses ordinary
/// transactions (PinRegistry.isPinned turns false; the engine reverts EngineNotPinned) instead of running the new code.
/// Owner admin paths still work in that state: schedule and cancel a change, re-pin and apply after the wait, recovery.
contract PinFailClosedV3ForkTest is Test {
    IFactoryFC constant FACTORY = IFactoryFC(0x14F2982D601c9458F93bd70B218933A6f8165e7b);
    address constant SAFE_L2 = 0xEdd160fEBBD92E350D4D398fb636302fccd67C7e;
    address constant FALLBACK = 0x3EfCBb83A4A7AfcB4F68D501E2c2203a38be77f4;
    PinRegistry constant REG = PinRegistry(LimitsLib.PIN_REGISTRY);
    Catalog constant CATALOG = Catalog(0x26C5437428cdD7e4854614DC5DDEFE2776B51dFe);
    address constant FLOOR_CPU = 0xB04EB79D1A5EECaabAAfF7B77d7c27578EE693FF; // Catalog #5: XOR built by REF from #1, #2, #3

    address owner = makeAddr("fc-owner");
    FengceGuardV3 guard;
    FengceSetupV3 setupper;
    ISafe safe;
    bytes32 maxBuyPin;

    function setUp() public {
        vm.createSelectFork("xlayer");
        string memory m2 = vm.readFile("../deployments/m2-demo-xlayer-196.json");
        string memory j = vm.readFile("../deployments/limits-xlayer-196.json");
        guard = FengceGuardV3(vm.parseJsonAddress(m2, ".guard"));
        setupper = FengceSetupV3(vm.parseJsonAddress(m2, ".setupV3"));
        maxBuyPin = vm.parseJsonBytes32(j, ".maxBuyPin");
        V3Lib.Install memory p;
        p.guard = address(guard);
        p.maxPerBuy = 2_000_000;
        p.maxBuyPin = maxBuyPin;
        safe = _create(abi.encodeCall(FengceSetupV3.setup, (p)), address(setupper));
        deal(LimitsLib.USDT0, address(safe), 5_000_000);
    }

    // ------------------------------------------------------------------ helpers

    function _create(bytes memory data, address to) internal returns (ISafe s) {
        address[] memory o = new address[](1);
        o[0] = owner;
        bytes memory init = abi.encodeCall(ISafe.setup, (o, 1, to, data, FALLBACK, address(0), 0, payable(address(0))));
        vm.prank(owner);
        s = ISafe(payable(FACTORY.createProxyWithNonce(SAFE_L2, init, uint256(keccak256(data)))));
    }

    function _exec(ISafe s, address to, bytes memory data, Enum.Operation op) internal returns (bool) {
        vm.prank(owner);
        return s.execTransaction(to, 0, data, op, 0, 0, 0, address(0), payable(address(0)), LimitsLib.ownerSignature(owner));
    }

    function _send(ISafe s, uint256 amount) internal returns (bool) {
        return _exec(s, LimitsLib.USDT0, abi.encodeCall(IERC20FC.transfer, (owner, amount)), Enum.Operation.Call);
    }

    /// Changes an address's code hash without changing how it runs (one byte appended after the code).
    function _changeCode(address a) internal {
        vm.etch(a, bytes.concat(a.code, hex"00"));
    }

    function _maxBuyInput(bytes32 pin) internal pure returns (FengceRulesV3.ConfigInput memory c) {
        c.pinId = pin;
        c.layout = LimitsLib.maxBuyLayout();
        c.bindings = new TxFacts.Binding[](2);
        c.bindings[0] = TxFacts.Binding(TxFacts.Source.AmountGt, 2_000_000);
        c.bindings[1] = TxFacts.Binding(TxFacts.Source.TokenIs, uint256(uint160(LimitsLib.USDT0)));
        c.recoveryDelay = LimitsLib.RECOVERY_DELAY;
        c.recoveryWindow = LimitsLib.RECOVERY_WINDOW;
        c.adminDelay = LimitsLib.ADMIN_DELAY;
    }

    // ------------------------------------------------------------------ 1. fail closed

    function test_processorCodeChange_refusesTransactions() public {
        assertTrue(_send(safe, 100_000), "allowed before");
        _changeCode(LimitsLib.MAX_BUY_CPU);
        assertFalse(REG.isPinned(maxBuyPin), "pin no longer matches");
        vm.expectRevert(abi.encodeWithSelector(PolicyEngine.EngineNotPinned.selector, maxBuyPin));
        _send(safe, 100_000);
    }

    function test_beaconImplementationChange_refusesTransactions() public {
        address impl = IBeaconFC(REG.circuitPin(maxBuyPin).beacon).implementation();
        _changeCode(impl);
        assertFalse(REG.isPinned(maxBuyPin), "pin no longer matches");
        vm.expectRevert(abi.encodeWithSelector(PolicyEngine.EngineNotPinned.selector, maxBuyPin));
        _send(safe, 100_000);
    }

    /// The policy is Catalog #5, built by REF from three circuits; their processor's code changes.
    function test_refBuiltCircuit_codeChange_refusesTransactions() public {
        bytes32 pin;
        for (uint256 i; i < CATALOG.count(); i++) {
            Catalog.Entry memory e = CATALOG.entryAt(i);
            PinRegistry.CircuitPin memory c = REG.circuitPin(e.pinId);
            if (c.processor == FLOOR_CPU && c.circuitId == 5) pin = e.pinId;
        }
        assertTrue(pin != bytes32(0), "Catalog #5 found");
        assertTrue(REG.circuitPin(pin).refClosureHash != keccak256(""), "a REF closure is pinned");
        (,,,, bytes32 netlistHash,) = REG.evalInfo(pin);
        Schema.Layout memory l;
        l.netlistHash = netlistHash;
        l.nIn = 2;
        l.fields = new Schema.Field[](2);
        l.fields[0] = Schema.Field(Schema.Kind.Bool, 0, 1, 0);
        l.fields[1] = Schema.Field(Schema.Kind.Flag, 1, 1, 1);
        FengceRulesV3.ConfigInput memory c = _maxBuyInput(pin);
        c.layout = l;
        c.bindings = new TxFacts.Binding[](1);
        c.bindings[0] = TxFacts.Binding(TxFacts.Source.AmountGt, 2_000_000);
        // a Safe whose policy is #5: configure, then both guards, in one batch before the guard is on
        ISafe s = _create("", address(0));
        bytes memory batch = abi.encodePacked(
            abi.encodePacked(uint8(0), address(guard), uint256(0), abi.encodeCall(FengceGuardV3.configure, (c)).length, abi.encodeCall(FengceGuardV3.configure, (c))),
            abi.encodePacked(uint8(0), address(s), uint256(0), uint256(36), abi.encodeWithSignature("setGuard(address)", address(guard))),
            abi.encodePacked(uint8(0), address(s), uint256(0), uint256(36), abi.encodeWithSignature("setModuleGuard(address)", address(guard)))
        );
        assertTrue(_exec(s, LimitsLib.MSCO, abi.encodeWithSignature("multiSend(bytes)", batch), Enum.Operation.DelegateCall), "installed with #5");
        deal(LimitsLib.USDT0, address(s), 1_000_000);
        assertTrue(_send(s, 100_000), "allowed before");
        _changeCode(FLOOR_CPU);
        vm.expectRevert(abi.encodeWithSelector(PolicyEngine.EngineNotPinned.selector, pin));
        _send(s, 100_000);
    }

    // ------------------------------------------------------------------ 2. owner admin still works

    function test_brokenPin_scheduleAndCancelStillWork() public {
        _changeCode(LimitsLib.MAX_BUY_CPU);
        bytes memory cfg = abi.encodeCall(FengceGuardV3.configure, (_maxBuyInput(maxBuyPin)));
        assertTrue(_exec(safe, address(guard), abi.encodeCall(guard.scheduleAdmin, (address(guard), cfg)), Enum.Operation.Call), "schedule passes");
        bytes32 id = guard.adminId(address(safe), address(guard), cfg);
        assertTrue(guard.adminReadyAt(id) != 0, "scheduled");
        assertTrue(_exec(safe, address(guard), abi.encodeCall(guard.cancelAdmin, (address(guard), cfg)), Enum.Operation.Call), "cancel passes");
        assertEq(guard.adminReadyAt(id), 0, "cancelled");
    }

    function test_brokenPin_rePinScheduledAndApplied_restoresTransactions() public {
        _changeCode(LimitsLib.MAX_BUY_CPU);
        // re-pin the same circuit against the code it runs now (a new certificate gives a new pin id)
        bytes32 newPin = REG.pin(LimitsLib.MAX_BUY_CPU, LimitsLib.MAX_BUY_ID, Schema.hash(LimitsLib.maxBuyLayout()), keccak256("fengce.re-pin.v1"));
        assertTrue(REG.isPinned(newPin), "new pin matches the new code");
        bytes memory cfg = abi.encodeCall(FengceGuardV3.configure, (_maxBuyInput(newPin)));
        assertTrue(_exec(safe, address(guard), abi.encodeCall(guard.scheduleAdmin, (address(guard), cfg)), Enum.Operation.Call), "schedule passes");
        vm.warp(block.timestamp + LimitsLib.ADMIN_DELAY + 1);
        assertTrue(_exec(safe, address(guard), cfg, Enum.Operation.Call), "apply passes after the wait");
        assertTrue(_send(safe, 100_000), "transactions run again on the re-pinned circuit");
    }

    function test_brokenPin_recoveryRemovesTheGuard() public {
        _changeCode(LimitsLib.MAX_BUY_CPU);
        assertTrue(_exec(safe, address(guard), abi.encodeCall(guard.scheduleRecovery, ()), Enum.Operation.Call), "scheduleRecovery passes (every owner signs)");
        vm.warp(block.timestamp + LimitsLib.RECOVERY_DELAY + 1);
        assertTrue(_exec(safe, address(safe), abi.encodeWithSignature("setModuleGuard(address)", address(0)), Enum.Operation.Call), "module guard removed");
        assertTrue(_exec(safe, address(safe), abi.encodeWithSignature("setGuard(address)", address(0)), Enum.Operation.Call), "guard removed");
        assertTrue(_send(safe, 100_000), "the Safe works without the guard");
    }

    /// Gap: the circuit behind quiet hours, hold lock and agent caps is fixed in the guard (nandPin, immutable). If its
    /// processor changes, re-pinning the policy restores ordinary transactions, but transactions those rules check stay
    /// refused until the processor is restored or recovery removes the guard.
    function test_gap_rulesCircuitCannotBeRePinned() public {
        uint8 h = uint8((block.timestamp / 1 hours) % 24);
        FengceRulesV3.Rules memory r = guard.rulesOf(address(safe));
        r.quietOn = true;
        r.quietStart = h;
        r.quietEnd = (h + 3) % 24;
        assertTrue(_exec(safe, address(guard), abi.encodeCall(guard.setRules, (r)), Enum.Operation.Call), "quiet hours on (a tightening)");
        _changeCode(LimitsLib.MAX_BUY_CPU);
        bytes32 newPin = REG.pin(LimitsLib.MAX_BUY_CPU, LimitsLib.MAX_BUY_ID, Schema.hash(LimitsLib.maxBuyLayout()), keccak256("fengce.re-pin.v1"));
        bytes memory cfg = abi.encodeCall(FengceGuardV3.configure, (_maxBuyInput(newPin)));
        assertTrue(_exec(safe, address(guard), abi.encodeCall(guard.scheduleAdmin, (address(guard), cfg)), Enum.Operation.Call), "schedule passes");
        vm.warp(block.timestamp + 1 days + 1);
        assertTrue(_exec(safe, address(guard), cfg, Enum.Operation.Call), "policy re-pinned");
        assertTrue(_send(safe, 100_000), "a plain send runs again");
        bytes32 nand = guard.nandPin();
        assertEq(nand, maxBuyPin, "the rules circuit is still the old NAND #2 pin");
        vm.expectRevert(abi.encodeWithSelector(PolicyEngine.EngineNotPinned.selector, nand));
        _exec(safe, LimitsLib.MSCO, LimitsLib.swapMultiSend(address(safe), LimitsLib.USDT0, LimitsLib.WOKB, 100_000, 0), Enum.Operation.DelegateCall);
    }

    // ------------------------------------------------------------------ 3. Admin key guard: delegatecall

    /// Bybit-style: the Safe is asked to delegatecall a contract that would rewrite it.
    function test_delegatecallToNonAllowlistedContract_refused() public {
        address attacker = address(new Rewriter());
        vm.expectRevert(abi.encodeWithSelector(FengceGuardV3.FengceDelegateCallDenied.selector, attacker));
        _exec(safe, attacker, abi.encodeCall(Rewriter.takeOver, (makeAddr("thief"))), Enum.Operation.DelegateCall);
    }
}

/// What a malicious delegatecall target looks like: it would overwrite the Safe's singleton slot.
contract Rewriter {
    function takeOver(address to) external {
        assembly {
            sstore(0, to)
        }
    }
}
