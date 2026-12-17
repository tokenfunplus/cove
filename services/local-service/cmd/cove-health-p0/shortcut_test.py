import json
import unittest

from shortcut import workflow


class ShortcutTest(unittest.TestCase):
    def test_independent_inputs(self):
        for mode, expected in [("steps", ["Steps"]), ("weight", ["Weight"]), ("check", [])]:
            with self.subTest(mode=mode):
                wf = workflow("test.local", mode)
                self.assertNotIn("WFWorkflowNoInputBehavior", wf)
                actions = wf["WFWorkflowActions"]
                names = [row["WFWorkflowActionIdentifier"] for row in actions]
                params = [row["WFWorkflowActionParameters"] for row in actions]
                filters = [item["WFContentItemFilter"]["Value"]["WFActionParameterFilterTemplates"]
                           for item in params if "WFContentItemFilter" in item]
                self.assertEqual([f[0]["Values"]["Enumeration"]["Value"] for f in filters], expected)
                if expected:
                    self.assertEqual(filters[0][1]["Operator"], 1002)
                    self.assertEqual(names[0], "is.workflow.actions.filter.health.quantity")
                self.assertEqual(names[-2], "is.workflow.actions.runsshscript")
                self.assertEqual(params[-2]["WFInput"]["Value"]["OutputUUID"], params[-3]["UUID"])
                body = params[-3]["WFTextActionText"]
                if mode == "check":
                    self.assertEqual(json.loads(body), {"schema": "cove.check/1"})
                else:
                    other = "kg" if mode == "steps" else "steps"
                    self.assertEqual(json.loads(body["Value"]["string"])[other], "-")


    def test_paired_input(self):
        for mode in ("steps", "weight", "distance", "minutes", "active", "photo"):
            with self.subTest(mode=mode):
                wf = workflow("test.local", mode, True, paired=True)
                self.assertTrue(wf["WFWorkflowHasShortcutInputVariables"])
                self.assertEqual(wf["WFWorkflowInputContentItemClasses"], ["WFStringContentItem"])
                guard = wf["WFWorkflowNoInputBehavior"]
                self.assertEqual(guard["Name"], "WFWorkflowNoInputBehaviorShowError")
                self.assertIn("Run Morsel Sync " + mode.title(), guard["Parameters"]["Error"])
                actions = wf["WFWorkflowActions"]
                params = [a["WFWorkflowActionParameters"] for a in actions]
                self.assertEqual(actions[-2]["WFWorkflowActionIdentifier"], "is.workflow.actions.runsshscript")
                ssh = params[-2]
                self.assertEqual(ssh["WFSSHPort"], "47962")
                self.assertEqual(ssh["WFSSHUser"]["Value"]["attachmentsByRange"]["{0, 1}"],
                                 {"Type": "ExtensionInput"})
                self.assertEqual(ssh["WFSSHScript"], "cove-health-v1")
                self.assertEqual(ssh["WFInput"]["Value"]["OutputUUID"], params[-3]["UUID"])
                self.assertEqual(json.dumps(wf).count("ExtensionInput"), 1)
                self.assertNotIn("session code", json.dumps(wf))
                self.assertEqual(sum("WFAskActionPrompt" in p for p in params), int(mode != "photo"))
        with self.assertRaises(ValueError):
            workflow("test.local", "steps", paired=True)

    def test_morsel_transfers(self):
        for mode, field in [("steps", "steps"), ("weight", "kg"), ("distance", "km"),
                            ("minutes", "minutes"), ("active", "active"), ("photo", "photo")]:
            with self.subTest(mode=mode):
                params = [a["WFWorkflowActionParameters"] for a in workflow("test.local", mode, True)["WFWorkflowActions"]]
                self.assertEqual(params[-2]["WFSSHPort"], "47962")
                body = json.loads(params[-3]["WFTextActionText"]["Value"]["string"])
                self.assertEqual(body[field], "\ufffc")


if __name__ == "__main__":
    unittest.main()
