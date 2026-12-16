"""Generate an unsigned Shortcuts workflow. Sign locally before transfer."""
import argparse
import plistlib
import uuid


def content(*parts):
    text = ""
    fields = {}
    for part in parts:
        if isinstance(part, str):
            text += part
        else:
            fields["{%d, 1}" % (len(text.encode("utf-16-le")) // 2)] = part
            text += "\ufffc"
    return {"WFSerializationType": "WFTextTokenString",
            "Value": {"string": text, "attachmentsByRange": fields}}


def token(output):
    return {"WFSerializationType": "WFTextTokenAttachment", "Value": output}


def workflow(host, metric, morsel=False, paired=False):
    if paired and (not morsel or metric == "check"):
        raise ValueError("Paired shortcuts require a Morsel transfer.")
    actions = []

    def action(kind, label, **params):
        ident = str(uuid.uuid4()).upper()
        params["UUID"] = ident
        actions.append({"WFWorkflowActionIdentifier": "is.workflow.actions." + kind,
                        "WFWorkflowActionParameters": params})
        return {"Type": "ActionOutput", "OutputUUID": ident, "OutputName": label}

    def ask(prompt, default=None):
        params = {"WFInputType": "Text", "WFAskActionPrompt": prompt}
        if default is not None:
            params["WFAskActionDefaultAnswer"] = content(default)
        return action("ask", "Provided Input", **params)

    def today(metric, latest=False):
        predicates = [
            {"Property": "Type", "Operator": 4, "Bounded": True, "Removable": False,
             "Values": {"Enumeration": {"WFSerializationType": "WFStringSubstitutableState",
                                         "Value": metric}}},
            {"Property": "Start Date", "Operator": 1002, "Bounded": True,
             "Removable": False, "Values": {"Number": "7", "Unit": 16}},
        ]
        params = {"WFContentItemFilter": {
            "WFSerializationType": "WFContentPredicateTableTemplate",
            "Value": {"WFActionParameterFilterPrefix": 1, "WFContentPredicateBoundedDate": False,
                      "WFActionParameterFilterTemplates": predicates}}}
        if latest:
            params.update(WFContentItemSortProperty="Start Date", WFContentItemSortOrder="Latest First",
                          WFContentItemLimitEnabled=True, WFContentItemLimitNumber=1)
        return action("filter.health.quantity", "Health Samples", **params)

    def detail(samples, field):
        return action("properties.health.quantity", field, WFInput=token(samples),
                      WFContentItemPropertyName=field)

    # A no-samples error can terminate the shortcut before an If block.
    # Read each metric independently so an unavailable weight never blocks steps.
    steps = mass = "-"
    if metric == "steps":
        activity = today("Steps")
        values = detail(activity, "Value")
        total = action("statistics", "Sum", WFStatisticsOperation="Sum", Input=token(values))
        steps = ask("Review today's steps against Health. Phone and Watch may overlap. "
                    "Use digits only. Cancel if unavailable.", total)
    elif metric == "weight":
        weight = today("Weight", latest=True)
        unit = detail(weight, "Unit")
        value = detail(weight, "Value")
        mass = ask(content("Today's latest weight (source unit: ", unit,
                           "). Confirm or convert to kg. Cancel if unavailable."), value)

    extra = []
    if metric in ("active", "distance", "minutes"):
        kind, field, unit = {
            "active": ("Active Energy", "active", "kcal"),
            "distance": ("Walking + Running Distance", "km", "km"),
            "minutes": ("Apple Exercise Time", "minutes", "minutes"),
        }[metric]
        samples = today(kind)
        amounts = detail(samples, "Value")
        total = action("statistics", "Sum", WFStatisticsOperation="Sum", Input=token(amounts))
        reviewed = ask(f"Check {kind} in Health. Enter today's total in {unit}, digits and decimal point only.", total)
        extra = ['","' + field + '":"', reviewed]
    elif metric == "photo":
        selected = action("selectphoto", "Photos", WFSelectMultiple=False)
        resized = action("image.resize", "Resized Image", WFImage=token(selected),
                         WFImageResizeWidth=720, WFImageResizeHeight="Auto")
        converted = action("image.convert", "Converted Image", WFInput=token(resized),
                           WFImageFormat="JPEG", WFImageCompressionQuality=0.65,
                           WFImagePreserveMetadata=False)
        encoded = action("base64encode", "Base64 Encoded", WFInput=token(converted),
                         WFBase64EncodeMode="Encode", WFBase64LineBreakMode="None")
        extra = ['","photo":"', encoded]
    # The system passes the one-use SSH username as Shortcut Input. Keep it
    # out of the measurement text, prompts, result and clipboard.
    code = ({"Type": "ExtensionInput"} if paired else
            ask("Enter the 8-digit session code shown in Cove on your Mac."))
    if metric == "check":
        body = action("gettext", "Text", WFTextActionText='{"schema":"cove.check/1"}\n')
    else:
        date = action("format.date", "Formatted Date",
                      WFDateFormatStyle="Custom", WFDateFormat="Custom", WFDateFormatString="yyyy-MM-dd",
                      WFDate=content({"Type": "CurrentDate"}))
        body = action("gettext", "Text", WFTextActionText=content(
            '{"schema":"cove.health/1","day":"', date, '","steps":"', steps, '","kg":"', mass, *extra, '"}\n'))
    reply = action("runsshscript", "Shell Script Result", WFSSHHost=host, WFSSHPort="47962" if morsel else "47961",
                   WFSSHUser=content(code), WFSSHAuthenticationType="SSH Key",
                   WFSSHScript="cove-health-v1", WFInput=token(body))
    action("showresult", "Result", Text=content(reply))
    inputs = {"WFWorkflowHasShortcutInputVariables": True,
              "WFWorkflowInputContentItemClasses": ["WFStringContentItem"],
              "WFWorkflowNoInputBehavior": {
                  "Name": "WFWorkflowNoInputBehaviorShowError",
                  "Parameters": {"Error": f"Open Apple Health in Morsel on your phone. Choose a transfer, then tap Run Morsel Sync {metric.title()} there to sign in."},
              }} if paired else {}
    return {**inputs, "WFWorkflowActions": actions, "WFWorkflowClientVersion": "2600",
            "WFWorkflowMinimumClientVersion": 900, "WFWorkflowTypes": [],
            "WFWorkflowIcon": {"WFWorkflowIconStartColor": 4274264319,
                               "WFWorkflowIconGlyphNumber": 61440}}


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("host")
    parser.add_argument("out", type=argparse.FileType("wb"))
    parser.add_argument("--morsel", action="store_true")
    parser.add_argument("--paired", action="store_true")
    parser.add_argument("--metric", choices=["steps", "weight", "check", "active", "distance", "minutes", "photo"], default="steps")
    args = parser.parse_args()
    plistlib.dump(workflow(args.host, args.metric, args.morsel, args.paired), args.out, fmt=plistlib.FMT_BINARY)
