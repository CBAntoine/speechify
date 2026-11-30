package com.cbantoine.pilot.phone

import android.graphics.Rect
import android.os.Build
import android.view.accessibility.AccessibilityNodeInfo
import android.view.accessibility.AccessibilityNodeInfo.AccessibilityAction
import com.cbantoine.pilot.agent.Box
import com.cbantoine.pilot.agent.UiNode

/** An Android view, as the screen builder reads it. */
class AndroidNode(val info: AccessibilityNodeInfo) : UiNode {
    override val className: String? get() = info.className?.toString()
    override val text: CharSequence? get() = info.text
    override val description: CharSequence? get() = info.contentDescription
    override val hint: CharSequence? get() = if (Build.VERSION.SDK_INT >= 26) info.hintText else null
    override val viewId: String? get() = info.viewIdResourceName
    override val bounds: Box by lazy {
        val r = Rect()
        info.getBoundsInScreen(r)
        Box(r.left, r.top, r.right, r.bottom)
    }
    override val visible: Boolean get() = info.isVisibleToUser
    override val clickable: Boolean get() = info.isClickable
    override val longClickable: Boolean get() = info.isLongClickable
    override val editable: Boolean get() = info.isEditable
    override val password: Boolean get() = info.isPassword
    override val checkable: Boolean get() = info.isCheckable
    @Suppress("DEPRECATION")
    override val checked: Boolean get() = info.isChecked
    override val scrollable: Boolean get() = info.isScrollable
    override val focused: Boolean get() = info.isFocused
    override val selected: Boolean get() = info.isSelected
    override val enabled: Boolean get() = info.isEnabled
    override val heading: Boolean get() = Build.VERSION.SDK_INT >= 28 && info.isHeading
    override val showingHint: Boolean get() = Build.VERSION.SDK_INT >= 26 && info.isShowingHintText
    override val role: String?
        get() = info.extras?.getCharSequence("AccessibilityNodeInfo.roleDescription")?.toString()
    override val stateText: CharSequence? get() = if (Build.VERSION.SDK_INT >= 30) info.stateDescription else null
    private val actions: List<Int> by lazy { info.actionList.map { it.id } }
    override val canScrollForward: Boolean
        get() = info.isScrollable && actions.any {
            it == AccessibilityNodeInfo.ACTION_SCROLL_FORWARD || it == AccessibilityAction.ACTION_SCROLL_DOWN.id ||
                it == AccessibilityAction.ACTION_SCROLL_RIGHT.id
        }
    override val canScrollBackward: Boolean
        get() = info.isScrollable && actions.any {
            it == AccessibilityNodeInfo.ACTION_SCROLL_BACKWARD || it == AccessibilityAction.ACTION_SCROLL_UP.id ||
                it == AccessibilityAction.ACTION_SCROLL_LEFT.id
        }
    override val childCount: Int get() = info.childCount
    override fun child(index: Int): UiNode? = info.getChild(index)?.let(::AndroidNode)
}
