import XCTest

final class SmokeTests: XCTestCase {
    private func keepScreenshot(_ app: XCUIApplication, named name: String) {
        let attachment = XCTAttachment(screenshot: app.screenshot())
        attachment.name = name
        attachment.lifetime = .keepAlways
        add(attachment)
    }

    func testLunaKeyboardAndNavigation() {
        continueAfterFailure = false
        let app = XCUIApplication()
        app.launch()
        let luna = app.links["Ask Luna"].firstMatch
        XCTAssertTrue(luna.waitForExistence(timeout: 30))
        luna.tap()
        let composer = app.textViews.firstMatch
        XCTAssertTrue(composer.waitForExistence(timeout: 15))
        composer.tap()
        XCTAssertTrue(app.keyboards.firstMatch.waitForExistence(timeout: 10), "Software keyboard must be visible")
        composer.typeText("Fictional native smoke check")
        XCTAssertTrue((composer.value as? String)?.contains("Fictional native smoke check") == true)
        keepScreenshot(app, named: "Luna with native software keyboard")
        let done = app.buttons["Done"].firstMatch
        XCTAssertTrue(done.waitForExistence(timeout: 5), "WebView keyboard dismissal control")
        done.tap()
        XCTAssertTrue(app.keyboards.firstMatch.waitForNonExistence(timeout: 5))
        let life = app.links["Life"].firstMatch
        XCTAssertTrue(life.waitForExistence(timeout: 5))
        life.tap()
        XCTAssertTrue(app.links.matching(NSPredicate(format: "label CONTAINS 'Fitness'")).firstMatch.waitForExistence(timeout: 10))
        app.links["Today"].firstMatch.tap()
        XCTAssertTrue(app.staticTexts["Your life today"].firstMatch.waitForExistence(timeout: 10))
        keepScreenshot(app, named: "Returned to Today")
    }

    func testWorkoutExperienceJourney() {
        continueAfterFailure = false
        let app = XCUIApplication()
        app.launch()

        let workout = app.links["Workout"].firstMatch
        XCTAssertTrue(workout.waitForExistence(timeout: 30), "Today must expose Workout quick capture")
        keepScreenshot(app, named: "Native experience - Today")
        workout.tap()

        let plan = app.buttons["Plan a workout"].firstMatch
        XCTAssertTrue(plan.waitForExistence(timeout: 15), "Fitness Today must offer workout planning")
        plan.tap()

        let name = app.textFields["Workout name"].firstMatch
        XCTAssertTrue(name.waitForExistence(timeout: 10), "Workout name field must be available")
        name.tap()
        name.typeText("Short native walk")
        let done = app.buttons["Done"].firstMatch
        XCTAssertTrue(done.waitForExistence(timeout: 5), "WebView keyboard dismissal control")
        done.tap()

        let save = app.buttons["Save plan"].firstMatch
        XCTAssertTrue(save.waitForExistence(timeout: 5) && save.isEnabled)
        save.tap()
        let savedTitle = app.staticTexts.matching(NSPredicate(format: "label BEGINSWITH 'Short native walk'")).firstMatch
        XCTAssertTrue(savedTitle.waitForExistence(timeout: 10), "Saved plan must appear")
        keepScreenshot(app, named: "Native experience - planned workout")

        let today = app.buttons["Today"].firstMatch
        XCTAssertTrue(today.waitForExistence(timeout: 5))
        today.tap()
        let start = app.buttons["Start this workout"].firstMatch
        XCTAssertTrue(start.waitForExistence(timeout: 10), "Saved workout must provide a start action")
        start.tap()
        XCTAssertTrue(app.buttons["Pause"].firstMatch.waitForExistence(timeout: 10))
        keepScreenshot(app, named: "Native experience - running workout")
    }
}
